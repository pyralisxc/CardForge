export const isMissingSupabaseTableError = (error: unknown): boolean =>
  typeof error === 'object'
  && error !== null
  && 'code' in error
  && (error as { code?: string }).code === 'PGRST205';

/**
 * PostgreSQL reports these classes before a statement commits: data exceptions
 * (22), integrity constraint violations (23) and syntax/privilege errors (42).
 * Any other write error, including a fetch failure that postgrest-js returns as
 * `{ data: null, error }`, is not proof that the write was rejected.
 */
export const isDefiniteSupabaseWriteRejection = (error: unknown): boolean =>
  typeof error === 'object'
  && error !== null
  && 'code' in error
  && typeof (error as { code?: unknown }).code === 'string'
  && /^(22|23|42)[0-9A-Z]{3}$/.test((error as { code: string }).code);

export const isSupabaseUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object'
  && error !== null
  && 'code' in error
  && (error as { code?: string }).code === '23505';
