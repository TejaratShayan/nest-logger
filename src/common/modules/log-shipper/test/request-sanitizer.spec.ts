import {
  diagnosticText,
  errorDetails,
  sanitizeUrl,
  snapshotBody,
} from '../infrastructure/masking/request-sanitizer';
import { maskLogBody } from '../infrastructure/masking/log-body.masker';

describe('request-sanitizer (adversarial & edge cases)', () => {
  describe('snapshotBody', () => {
    it('allows shared non-circular DAG references without false circular_reference', () => {
      const shared = { currency: 'IRR', amount: 500 };
      const body = { debit: shared, credit: shared, list: [shared, shared] };

      const snap = snapshotBody(body);
      expect(snap.truncated).toBe(false);
      expect(snap.reason).toBeUndefined();
      expect(JSON.parse(snap.json)).toEqual({
        debit: { currency: 'IRR', amount: 500 },
        credit: { currency: 'IRR', amount: 500 },
        list: [
          { currency: 'IRR', amount: 500 },
          { currency: 'IRR', amount: 500 },
        ],
      });

      expect(maskLogBody(body, { maxBytes: 4096 })).toEqual({
        debit: { currency: 'IRR', amount: 500 },
        credit: { currency: 'IRR', amount: 500 },
        list: [
          { currency: 'IRR', amount: 500 },
          { currency: 'IRR', amount: 500 },
        ],
      });
    });

    it('detects true circular references in objects and arrays', () => {
      const obj: Record<string, unknown> = { ok: true };
      obj.self = obj;
      const objSnap = snapshotBody(obj);
      expect(objSnap.reason).toBe('circular_reference');
      expect(maskLogBody(obj, { maxBytes: 1024 })).toEqual({ unserializable: true });

      const arr: unknown[] = [1];
      arr.push(arr);
      const arrSnap = snapshotBody(arr);
      expect(arrSnap.reason).toBe('circular_reference');
      expect(maskLogBody(arr, { maxBytes: 1024 })).toEqual({ unserializable: true });
    });

    it('handles BigInt, NaN, Infinity, Dates, invalid Dates, null-prototype objects', () => {
      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto.key = 'val';
      const input = {
        big: BigInt('900719925474099312345'),
        nan: Number.NaN,
        inf: Number.POSITIVE_INFINITY,
        negInf: Number.NEGATIVE_INFINITY,
        validDate: new Date('2026-01-02T03:04:05.678Z'),
        invalidDate: new Date('not-a-date'),
        nullProto,
      };

      const parsed = JSON.parse(snapshotBody(input).json);
      expect(parsed).toEqual({
        big: '900719925474099312345',
        nan: null,
        inf: null,
        negInf: null,
        validDate: '2026-01-02T03:04:05.678Z',
        invalidDate: null,
        nullProto: { key: 'val' },
      });
    });

    it('handles sparse arrays as null holes without flagging accessor truncation', () => {
      // eslint-disable-next-line no-sparse-arrays
      const sparse = [1, , 3];
      const snap = snapshotBody(sparse);
      expect(snap.truncated).toBe(false);
      expect(snap.reason).toBeUndefined();
      expect(JSON.parse(snap.json)).toEqual([1, null, 3]);
    });

    it('omits Symbols, functions, Buffers, TypedArrays, ArrayBuffers, and class instances', () => {
      expect(snapshotBody(Symbol('s')).reason).toBe('unsupported');
      expect(maskLogBody(Symbol('s'), { maxBytes: 1024 })).toEqual({ unserializable: true });
      expect(snapshotBody({ buf: Buffer.from('secret') }).reason).toBe('binary');
      expect(snapshotBody({ view: new Uint8Array([1, 2, 3]) }).reason).toBe('binary');
      expect(snapshotBody({ ab: new ArrayBuffer(8) }).reason).toBe('binary');

      class Custom {
        x = 1;
      }
      expect(snapshotBody({ inst: new Custom() }).reason).toBe('non_json_object');
    });

    it('respects maxBytes > 32768 in snapshotBody and maskLogBody and reports real bytes on truncation', () => {
      const items = Array.from({ length: 40 }, (_, i) => ({
        id: i,
        text: 'a'.repeat(1000),
      }));
      // ~41KB serialized
      const smallSnap = snapshotBody(items);
      expect(smallSnap.truncated).toBe(true);
      expect(smallSnap.reason).toBe('encoded_body_limit');
      expect(smallSnap.bytes).toBeGreaterThan(32_768);

      const largeMasked = maskLogBody(items, { maxBytes: 65_536 });
      expect(Array.isArray(largeMasked)).toBe(true);
      expect((largeMasked as unknown[]).length).toBe(40);

      const truncatedMasked = maskLogBody(items, { maxBytes: 32_768 }) as {
        truncated: boolean;
        bytes: number;
      };
      expect(truncatedMasked.truncated).toBe(true);
      expect(truncatedMasked.bytes).toBeGreaterThan(32_768);
    });

    it('marks nested non-JSON body strings exceeding MAX_STRING_LENGTH as truncated', () => {
      const snap = snapshotBody({ body: 'x'.repeat(5000) });
      expect(snap.truncated).toBe(true);
      expect(snap.reason).toBe('text_limit');
      expect(JSON.parse(snap.json).body).toContain('...[TRUNCATED]');
    });

    it('parses and redacts JSON-encoded nested body strings and Keycloak password objects', () => {
      const snap = snapshotBody({
        body: JSON.stringify({ password: 'raw', safe: 'ok' }),
        cred: { type: 'password', value: 'kc-secret' },
        msg: 'کد اعتبار سنجی شما 987654 است',
      });
      const parsed = JSON.parse(snap.json);
      expect(parsed.body).toEqual({ password: '*******', safe: 'ok' });
      expect(parsed.cred).toEqual({ type: 'password', value: '*******' });
      expect(parsed.msg).toBe('کد اعتبار سنجی شما ******* است');
    });

    it('masks cvv and cvv2 automatically via maskLogBody', () => {
      expect(
        maskLogBody({ cvv: '123', cvv2: '4567', amount: 100 }, { maxBytes: 1024 }),
      ).toEqual({ cvv: '*******', cvv2: '*******', amount: 100 });
    });

    it('enforces depth limit, array item limit, and object key limit', () => {
      let deep: Record<string, unknown> = { leaf: true };
      for (let i = 0; i < 15; i++) deep = { next: deep };
      expect(snapshotBody(deep).reason).toBe('depth_limit');

      const manyItems = Array.from({ length: 150 }, (_, i) => i);
      const arrSnap = snapshotBody(manyItems);
      expect(arrSnap.reason).toBe('array_limit');
      expect(JSON.parse(arrSnap.json)).toHaveLength(100);

      const manyKeys: Record<string, number> = {};
      for (let i = 0; i < 150; i++) manyKeys[`k${i}`] = i;
      const objSnap = snapshotBody(manyKeys);
      expect(objSnap.reason).toBe('object_limit');
      expect(Object.keys(JSON.parse(objSnap.json))).toHaveLength(100);
    });
  });

  describe('sanitizeUrl', () => {
    it('redacts userinfo even when password contains @ without harming @ in path', () => {
      expect(sanitizeUrl('https://user:p@ss@word@example.com/v1/@handle')).toBe(
        'https://*******@example.com/v1/@handle',
      );
      expect(sanitizeUrl('https://example.com/@public-user/profile')).toBe(
        'https://example.com/@public-user/profile',
      );
    });

    it('preserves #fragment separately from query params and redacts fragment secrets', () => {
      expect(
        sanitizeUrl('https://example.com/cb?foo=1&token=SECRET#access_token=LEAKED&state=ok'),
      ).toBe('https://example.com/cb?foo=1&token=*******#access_token=*******&state=ok');

      expect(sanitizeUrl('/v1/items?a=1#section-2')).toBe('/v1/items?a=1#section-2');
      expect(
        sanitizeUrl('https://example.com/cb#customKey=topsecret', ['customKey']),
      ).toBe('https://example.com/cb#customKey=*******');
    });

    it('handles non-string and blank inputs safely', () => {
      expect(sanitizeUrl(null)).toBe('');
      expect(sanitizeUrl(undefined)).toBe('');
      expect(sanitizeUrl('   ')).toBe('');
    });
  });

  describe('diagnosticText and errorDetails', () => {
    it('redacts Bearer tokens, JWTs, inline credentials, and Persian OTPs', () => {
      const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig123';
      expect(diagnosticText(`Authorization: Bearer secret123 and ${jwt}`)).not.toMatch(
        /secret123|eyJhbGci/,
      );
      expect(diagnosticText('failed with password=hunter2')).not.toContain('hunter2');
      expect(diagnosticText('کد اعتبار سنجی 12345')).toBe('کد اعتبار سنجی *******');
      expect(diagnosticText(12345)).toBe('');
    });

    it('retains stack frames for scoped packages (@org/pkg) and [as alias] while categorizing errors', () => {
      const err = new Error('connect ECONNREFUSED 10.0.0.1:5432');
      err.stack = [
        'Error: connect ECONNREFUSED 10.0.0.1:5432',
        '    at Client.query (/app/node_modules/@nest-infra/logger/dist/index.js:42:11)',
        '    at Object.run [as handle] (C:\\app\\src\\main.ts:10:5)',
      ].join('\n');

      const details = errorDetails(err);
      expect(details['error.category']).toBe('connection_failure');
      expect(details['error.stack']).toContain('@nest-infra/logger');
      expect(details['error.stack']).toContain('[as handle]');
      expect(details['error.fingerprint']).toHaveLength(24);
    });

    it('classifies timeout, access_denied, request_rejected, null_reference, and fallback categories', () => {
      expect(errorDetails(new Error('upstream timed out'))['error.category']).toBe('timeout');
      expect(errorDetails(new Error('Unauthorized access'))['error.category']).toBe('access_denied');
      expect(errorDetails(new Error('Too many requests'))['error.category']).toBe('request_rejected');
      expect(
        errorDetails(new TypeError("Cannot read properties of undefined (reading 'id')"))[
          'error.category'
        ],
      ).toBe('null_reference');
      expect(errorDetails(new Error('generic failure'))['error.category']).toBe('application_error');
      expect(errorDetails(null)['error.type']).toBe('Error');
    });
  });
});
