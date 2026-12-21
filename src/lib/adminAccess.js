// Only a completed lookup can deny access. Ignore results from an older
// session/check so they cannot override the current account's permissions.
export function createAdminAccessChecker(lookup, onChange) {
  let version = 0
  let disposed = false
  return {
    async check(user) {
      if (disposed) return
      const request = ++version
      const userId = user?.id ?? null
      if (!user) {
        onChange({ userId, status: 'denied' })
        return
      }
      onChange({ userId, status: 'checking' })
      try {
        const { data, error } = await lookup(user.email)
        if (disposed || request !== version) return
        if (error) throw error
        onChange({ userId, status: data ? 'allowed' : 'denied' })
      } catch {
        if (!disposed && request === version) onChange({ userId, status: 'error' })
      }
    },
    dispose() { disposed = true; version += 1 },
  }
}
