export type DifficultyId = 'normal' | 'hard' | 'nightmare' | 'inferno';

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  badge: string;
  colorCss: string;
  description: string;
  enemyHpMult: number;
  enemyDmgMult: number;
  enemySpeedMult: number;
  spawnDensityMult: number;
  bossCdMult: number;
  playerInvulnSec: number;
  healMult: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  normal: {
    id: 'normal',
    name: '普通（無雙）',
    badge: '普通',
    colorCss: '#38e54d',
    description: '輕鬆割草體驗，回血充足、容錯高。',
    enemyHpMult: 1.0,
    enemyDmgMult: 1.0,
    enemySpeedMult: 1.0,
    spawnDensityMult: 1.0,
    bossCdMult: 1.0,
    playerInvulnSec: 0.38,
    healMult: 1.0,
  },
  hard: {
    id: 'hard',
    name: '困難（血戰）',
    badge: '困難',
    colorCss: '#ffd166',
    description: '怪物傷害 2.2x、回血減半，需靈活閃避 Boss 重擊。',
    enemyHpMult: 1.55,
    enemyDmgMult: 2.2,
    enemySpeedMult: 1.15,
    spawnDensityMult: 1.18,
    bossCdMult: 0.84,
    playerInvulnSec: 0.23,
    healMult: 0.55,
  },
  nightmare: {
    id: 'nightmare',
    name: '夢魘（煉獄）',
    badge: '夢魘',
    colorCss: '#ff7b29',
    description: '怪物傷害 3.6x、移速暴增、回血銳減，走位失誤極易暴斃！',
    enemyHpMult: 2.3,
    enemyDmgMult: 3.6,
    enemySpeedMult: 1.28,
    spawnDensityMult: 1.35,
    bossCdMult: 0.72,
    playerInvulnSec: 0.14,
    healMult: 0.28,
  },
  inferno: {
    id: 'inferno',
    name: '地獄（深淵）',
    badge: '地獄',
    colorCss: '#ff1e56',
    description: '極限生死戰！傷害 5.2x、幾乎無補血，一瞬間失誤即陣亡！',
    enemyHpMult: 3.3,
    enemyDmgMult: 5.2,
    enemySpeedMult: 1.4,
    spawnDensityMult: 1.5,
    bossCdMult: 0.6,
    playerInvulnSec: 0.09,
    healMult: 0.12,
  },
};

export const DIFFICULTY_LIST: DifficultyConfig[] = [
  DIFFICULTIES.normal,
  DIFFICULTIES.hard,
  DIFFICULTIES.nightmare,
  DIFFICULTIES.inferno,
];

export function getDifficultyConfig(id?: string): DifficultyConfig {
  if (id && id in DIFFICULTIES) {
    return DIFFICULTIES[id as DifficultyId];
  }
  return DIFFICULTIES.normal;
}
