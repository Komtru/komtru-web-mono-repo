/**
 * F-038's two routes, both under the trade they belong to. Nothing links to a review form from anywhere
 * but a finished trade: the reference's own note on AC5 is "only reachable from a completed Trade", and a
 * rating that is not earned on a trade is the thing the platform refuses.
 *
 * `/trades/<code>/review` is the same screen reached by Trade Code, which is where the notification lands.
 */
export const reviewHref = (tradeId: string): string => `/trade/${tradeId}/review`;
export const respondHref = (tradeId: string): string => `/trade/${tradeId}/review/respond`;
