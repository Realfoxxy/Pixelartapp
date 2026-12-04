let nextId = 1;
/** Unique id within this app session. */
export const newId = (prefix: string): string => `${prefix}${nextId++}`;
