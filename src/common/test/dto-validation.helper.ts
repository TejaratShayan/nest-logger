/**
 * Test helpers for the GraphQL input DTO specs.
 *
 * They run a plain object through the same two steps `ValidateGraphqlInput` runs at request time —
 * `plainToInstance` then `validate` with `whitelist: true` — and hand back what a spec needs to
 * assert on: the devKeys of every failing rule and the instance the handler would receive.
 *
 * @example
 * const { devKeys } = await validateInput(CreateClientInput, { name: '' });
 * expect(devKeys).toContain(ClientValidationErrorCode.VLD_CL_1101);
 */
import 'reflect-metadata';

import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';

/** What one validation run produced. */
export interface InputValidationResult<T> {
  /** The DTO instance after transformation and whitelisting — what the handler would receive. */
  instance: T;
  /** The devKey of every failing rule, nested errors included, in the order class-validator reports them. */
  devKeys: string[];
}

/**
 * Collects the devKey of every failing constraint, walking into nested errors.
 *
 * @param errors - The errors `validate` returned.
 * @returns Every devKey found; a constraint without a devKey is reported as `NO_DEVKEY:<name>` so a
 * validator that forgot its devKey shows up in the assertion instead of vanishing.
 *
 * @example
 * collectDevKeys(await validate(dto)); // ['VLD_CL_1101']
 */
export function collectDevKeys(errors: ValidationError[]): string[] {
  const keys: string[] = [];
  for (const error of errors) {
    for (const constraint of Object.keys(error.constraints ?? {})) {
      const devKey = error.contexts?.[constraint]?.devKey;
      keys.push(
        typeof devKey === 'string' ? devKey : `NO_DEVKEY:${constraint}`,
      );
    }
    keys.push(...collectDevKeys(error.children ?? []));
  }
  return keys;
}

/**
 * Validates a plain object as the GraphQL pipe would.
 *
 * @param cls - The `@InputType` / `@ArgsType` class.
 * @param plain - The input as a GraphQL client would send it.
 * @returns The transformed instance and the devKeys of every failing rule.
 *
 * @example
 * const { devKeys, instance } = await validateInput(PaginationArgs, { page: 1, limit: 10 });
 * // devKeys: [], instance: PaginationArgs { page: 1, limit: 10 }
 */
export async function validateInput<T extends object>(
  cls: ClassConstructor<T>,
  plain: object,
): Promise<InputValidationResult<T>> {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance, { whitelist: true });
  return { instance, devKeys: collectDevKeys(errors) };
}
