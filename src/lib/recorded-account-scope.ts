const MAX_ACCOUNTS = 20

export function isRecordedAccountScope(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_ACCOUNTS &&
    value.every(
      (id) =>
        typeof id === 'string' &&
        id.length > 0 &&
        id.length <= 200 &&
        id.trim() === id &&
        !Array.from(id).some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127
        )
    ) &&
    new Set(value).size === value.length
  )
}
