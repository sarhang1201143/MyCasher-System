export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function check(condition, message = 'تکایە زانیارییەکان بپشکنەوە.', status = 400) {
  if (!condition) throw new ApiError(status, message)
}

export function text(value, limit, optional = false) {
  check(typeof value === 'string')
  const result = value.trim()
  check((optional || result) && result.length <= limit)
  return result
}
