// The two coverage reads (T-093, design §7.8), for a signed-in consumer deciding how to ship.
//
// `CONSUMER` scope and no permission: coverage is not anybody's private data — it is which terminals
// Park can carry a parcel through today, the same answer the ship step already embeds in its options.
// It is still behind a session, because an open endpoint listing every hub and its address is a map
// of the network for anyone who wants one.
//
// No money and no people: a hub's address and hours, never an agent's name (C23, and the parked
// question about naming anyone at a hub).
import type { z } from 'zod';
import { hubsServingCity, serviceableCities, type CoverageDeps } from '../services/coverage.service.js';
import type { ParkPorts } from '../services/ports.js';
import type { coverageQuery, cityHubsParams } from './validations.js';

export interface CoverageHttpDeps {
  coverage: () => CoverageDeps;
  ports: () => ParkPorts;
}

/**
 * Every city Park serves, with its state and city names resolved through geo.
 *
 * A city whose catalogue row has gone is dropped rather than shown with a blank name: park stores a
 * `city_id` and nothing else, and a nameless row on a seller's screen is worse than one fewer.
 */
export const coverageHandler = async (deps: CoverageHttpDeps, query: z.output<typeof coverageQuery>) => {
  const page = { limit: query.limit, offset: (query.page - 1) * query.limit };
  const { items, total } = await serviceableCities(deps.coverage(), page);
  const labels = await deps.ports().locationLabels(items.map((item) => item.cityId));
  const byId = new Map(labels.map((label) => [label.cityId, label]));
  return {
    items: items.flatMap((item) => {
      const label = byId.get(item.cityId);
      return label
        ? [
            {
              cityId: item.cityId,
              cityName: label.cityName,
              stateId: label.stateId,
              stateName: label.stateName,
              hubCount: item.hubCount,
            },
          ]
        : [];
    }),
    page: query.page,
    limit: query.limit,
    total,
  };
};

/** The hubs a seller may choose in one city. Paginated, like everything else that lists. */
export const cityHubsHandler = async (
  deps: CoverageHttpDeps,
  params: z.output<typeof cityHubsParams>,
  query: z.output<typeof coverageQuery>,
) => {
  const page = { limit: query.limit, offset: (query.page - 1) * query.limit };
  const { items, total } = await hubsServingCity(deps.coverage(), params.cityId, page);
  return { items, page: query.page, limit: query.limit, total };
};
