/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Targeted, non-destructive runtime polyfills for Chrome 109 (Windows 7) and older Chromium builds.
 * Never overrides existing native browser implementations.
 */

export function applyMinimalPolyfills(): void {
  if (typeof window === 'undefined') return;

  // 1. ES2023 Array.prototype.toSorted (Chrome 110+ -> missing in Chrome 109)
  if (typeof (Array.prototype as any).toSorted !== 'function') {
    Object.defineProperty(Array.prototype, 'toSorted', {
      value: function <T>(this: T[], compareFn?: (a: T, b: T) => number): T[] {
        return Array.from(this).sort(compareFn);
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 2. ES2023 Array.prototype.toReversed (Chrome 110+ -> missing in Chrome 109)
  if (typeof (Array.prototype as any).toReversed !== 'function') {
    Object.defineProperty(Array.prototype, 'toReversed', {
      value: function <T>(this: T[]): T[] {
        return Array.from(this).reverse();
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 3. ES2023 Array.prototype.findLast (Chrome 97+, fallback for older builds)
  if (typeof (Array.prototype as any).findLast !== 'function') {
    Object.defineProperty(Array.prototype, 'findLast', {
      value: function <T>(
        this: T[],
        predicate: (value: T, index: number, array: T[]) => boolean,
        thisArg?: unknown
      ): T | undefined {
        for (let i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) {
            return this[i];
          }
        }
        return undefined;
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 4. ES2023 Array.prototype.findLastIndex (Chrome 97+, fallback for older builds)
  if (typeof (Array.prototype as any).findLastIndex !== 'function') {
    Object.defineProperty(Array.prototype, 'findLastIndex', {
      value: function <T>(
        this: T[],
        predicate: (value: T, index: number, array: T[]) => boolean,
        thisArg?: unknown
      ): number {
        for (let i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) {
            return i;
          }
        }
        return -1;
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 5. ES2022 Array.prototype.at (Chrome 92+, fallback for older builds)
  if (typeof (Array.prototype as any).at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value: function <T>(this: T[], index: number): T | undefined {
        const len = this.length;
        const relativeIndex = Math.trunc(index) || 0;
        const k = relativeIndex >= 0 ? relativeIndex : len + relativeIndex;
        if (k < 0 || k >= len) return undefined;
        return this[k];
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 6. ES2022 Object.hasOwn (Chrome 93+, fallback for older builds)
  if (typeof (Object as any).hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      value: function (obj: object, prop: PropertyKey): boolean {
        if (obj == null) {
          throw new TypeError('Cannot convert undefined or null to object');
        }
        return Object.prototype.hasOwnProperty.call(Object(obj), prop);
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 7. ES2021 String.prototype.replaceAll (Chrome 85+, fallback for older builds)
  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      value: function (
        this: string,
        search: string | RegExp,
        replacement: string | ((substring: string, ...args: any[]) => string)
      ): string {
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError('String.prototype.replaceAll called with a non-global RegExp argument');
          }
          return this.replace(search, replacement as any);
        }
        const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return this.replace(new RegExp(escaped, 'g'), replacement as any);
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  // 8. ES2020 Promise.allSettled fallback
  if (typeof Promise.allSettled !== 'function') {
    (Promise as any).allSettled = function (promises: Iterable<Promise<unknown>>) {
      return Promise.all(
        Array.from(promises).map((p) =>
          Promise.resolve(p).then(
            (value) => ({ status: 'fulfilled' as const, value }),
            (reason) => ({ status: 'rejected' as const, reason })
          )
        )
      );
    };
  }

  // 9. crypto.randomUUID fallback (uses crypto.getRandomValues when available)
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function' && typeof crypto.getRandomValues === 'function') {
    try {
      Object.defineProperty(crypto, 'randomUUID', {
        value: function (): `${string}-${string}-${string}-${string}-${string}` {
          const bytes = new Uint8Array(16);
          crypto.getRandomValues(bytes);
          bytes[6] = (bytes[6] & 0x0f) | 0x40;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as `${string}-${string}-${string}-${string}-${string}`;
        },
        configurable: true,
      });
    } catch {
      // Ignore if host locks crypto object
    }
  }
}

applyMinimalPolyfills();
