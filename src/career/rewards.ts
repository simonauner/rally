import { MAX_MONEY, type CareerState } from '../account/protocol';

interface Reward {
  cash?: number;
  cosmetics?: { car: string; id: string }[];
}

/** One key per source and occurrence. Save the returned career together with the event result. */
export function grantReward(c: CareerState, key: string, reward: Reward): CareerState {
  const claims = c.specialClaims ?? [];
  if (claims.includes(key) || claims.length >= 100 || !/^[a-z0-9-]{1,48}$/.test(key)) return c;
  const cash = reward.cash ?? 0;
  if (!Number.isSafeInteger(cash) || cash < 0 || c.money + cash > MAX_MONEY) return c;
  let garage = c.garage;
  for (const { car, id } of reward.cosmetics ?? []) {
    const owned = garage[car];
    if (!owned || !/^[a-z0-9-]{1,30}$/.test(id)) return c;
    const items = owned.cosmetics ?? [];
    if (items.includes(id)) continue;
    if (items.length >= 200) return c;
    garage = { ...garage, [car]: { ...owned, cosmetics: [...items, id] } };
  }
  return { ...c, garage, money: c.money + cash, specialClaims: [...claims, key] };
}
