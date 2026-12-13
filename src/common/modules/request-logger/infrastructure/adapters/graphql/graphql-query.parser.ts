import {
  FieldNode,
  Kind,
  OperationDefinitionNode,
  parse,
  ValueNode,
} from 'graphql';

export type GraphqlSelection = string | Record<string, GraphqlSelection[]>;

export interface StructuredGraphqlQuery {
  query: string;
  selected: GraphqlSelection[];
  input: Record<string, unknown>;
}

export function parseStructuredGraphqlQuery(
  query: string | undefined,
): StructuredGraphqlQuery | null {
  if (!query) {
    return null;
  }

  try {
    const document = parse(query);
    const operation = document.definitions.find(
      (def): def is OperationDefinitionNode =>
        def.kind === Kind.OPERATION_DEFINITION,
    );

    if (!operation) {
      return null;
    }

    return {
      query: operation.operation,
      selected: operation.selectionSet.selections
        .filter((s): s is FieldNode => s.kind === Kind.FIELD)
        .map((field) => mapField(field)),
      input: operation.selectionSet.selections.reduce<Record<string, unknown>>(
        (acc, selection) => {
          if (selection.kind !== Kind.FIELD) {
            return acc;
          }
          for (const argument of selection.arguments ?? []) {
            acc[argument.name.value] = mapValue(argument.value);
          }
          return acc;
        },
        {},
      ),
    };
  } catch {
    return null;
  }
}

function mapField(field: FieldNode): GraphqlSelection {
  if (field.selectionSet && field.selectionSet.selections.length > 0) {
    const nested = field.selectionSet.selections
      .filter((s): s is FieldNode => s.kind === Kind.FIELD)
      .map((subField) => mapField(subField));

    if (nested.length > 0) {
      return { [field.name.value]: nested };
    }
  }

  return field.name.value;
}

function mapValue(value: ValueNode): unknown {
  switch (value.kind) {
    case Kind.INT:
      return Number.parseInt(value.value, 10);
    case Kind.FLOAT:
      return Number.parseFloat(value.value);
    case Kind.STRING:
    case Kind.ENUM:
      return value.value;
    case Kind.BOOLEAN:
      return value.value;
    case Kind.NULL:
      return null;
    case Kind.LIST:
      return value.values.map((item) => mapValue(item));
    case Kind.OBJECT: {
      const object: Record<string, unknown> = {};
      for (const field of value.fields) {
        object[field.name.value] = mapValue(field.value);
      }
      return object;
    }
    case Kind.VARIABLE:
      return { variable: value.name.value };
    default:
      return null;
  }
}
