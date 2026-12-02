import "fake-indexeddb/auto"

class MemoryStorage {
  private data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v))
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
  clear() {
    this.data.clear()
  }
}

const g = globalThis as Record<string, unknown>
for (const name of ["localStorage", "sessionStorage"]) {
  if (typeof g[name] === "undefined" || typeof (g[name] as Storage)?.getItem !== "function") {
    Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true })
  }
}
