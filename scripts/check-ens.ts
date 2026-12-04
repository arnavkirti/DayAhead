import { normalize } from 'viem/ens';
import { publicClient, env } from '../shared/config';
const root = env('PROVIDER_ENS');
for (const k of ['description', 'dayahead.gateway', 'dayahead.redeemer', 'dayahead.agents'])
  console.log(k, '=', await publicClient.getEnsText({ name: normalize(root), key: k }));
console.log('research =', await publicClient.getEnsAddress({ name: normalize(`research.${root}`) }));
