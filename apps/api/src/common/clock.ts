/** Injectable time source so throttle and session-expiry tests don't wait real time (plan section 6). */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
