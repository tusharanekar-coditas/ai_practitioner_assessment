// Request augmentation shared by all modules.

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express's documented way to extend Request
  namespace Express {
    interface Request {
      /** Parsed values from `validate()`. */
      validated?: { body?: unknown; params?: unknown; query?: unknown };
    }
  }
}

export {};
