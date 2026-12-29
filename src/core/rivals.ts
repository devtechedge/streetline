export type RivalDrivingStyle = 'sprinter' | 'apexDrifter' | 'blocker' | 'cleanLine' | 'closer';

export interface RivalProfile {
  id: string;
  name: string;
  vehicleId: string;
  color: string;
  accentColor: string;
  preferredDistrict: 'highway' | 'hills' | 'canals' | 'docks' | 'downtown';
  style: RivalDrivingStyle;
  baseAggression: number;
}

export const RIVAL_PROFILES: RivalProfile[] = [
  {
    id: 'koda_v',
    name: 'Koda V.',
    vehicleId: 'volta_hatch',
    color: '#00d9f5',
    accentColor: '#111418',
    preferredDistrict: 'downtown',
    style: 'cleanLine',
    baseAggression: 0.89,
  },
  {
    id: 'mira_k',
    name: 'Mira K.',
    vehicleId: 'tundra_wr',
    color: '#ff2e93',
    accentColor: '#f5d000',
    preferredDistrict: 'hills',
    style: 'apexDrifter',
    baseAggression: 0.92,
  },
  {
    id: 'jules_t',
    name: 'Jules T.',
    vehicleId: 'ironclad_v8',
    color: '#f59e0b',
    accentColor: '#111418',
    preferredDistrict: 'docks',
    style: 'blocker',
    baseAggression: 0.95,
  },
  {
    id: 'ren_s',
    name: 'Ren S.',
    vehicleId: 'ronin_drift',
    color: '#10b981',
    accentColor: '#00f0ff',
    preferredDistrict: 'canals',
    style: 'apexDrifter',
    baseAggression: 0.97,
  },
  {
    id: 'nova_d',
    name: 'Nova D.',
    vehicleId: 'corteza_v10',
    color: '#a855f7',
    accentColor: '#f5d000',
    preferredDistrict: 'highway',
    style: 'closer',
    baseAggression: 1.0,
  },
];

export function getRivalProfileByName(name: string): RivalProfile | undefined {
  return RIVAL_PROFILES.find((r) => r.name === name);
}
