import type { GameDefinition } from '../../lib/game-library';

export const numberDefense: GameDefinition = {
  id: 'number-defense',
  name: '数字塔防',
  href: '/number-defense/',
  cover: '/images/number-defense-cover.svg',
  logo: '/images/number-defense-logo.svg',
  background: '/images/number-defense-background.svg',
  backgroundPosition: '72% center',
  backgroundColor: '#222728',
  theme: 'dark',
  ui: {
    text: '#f3f4e9',
    muted: '#c2c9bc',
    accent: '#cce979',
    selection: '#cce979',
    button: '#c7e67b',
    buttonText: '#20251d',
    panel: '#252d28ab',
    border: '#a7bd8c68',
    overlay: '#171b1c24',
    mobileOverlay: '#202627eb',
    dialog: '#222927ef',
  },
  tags: ['塔防', '策略', '数字运算'],
  description: '把加减乘除排成一道防线，让入侵的数字收敛到零。',
  instructions: [
    '选择运算塔，再点击道路旁的空格建造。点击已建塔可查看攻击半径、相邻八格和两轮结算值，也可以全额回收。',
    '每轮先乘除后加减，先同步结算上下左右，再用整轮结果结算四个斜角。塔间保留小数，命中敌人时塔值向零取整。',
    '普通敌人数值小于 1 即消灭。精英只有进入 (−1, 1) 才会消失，越过零后仍会以负数继续前进。',
    '三个测试关可自由选择。按 1 至 4 选塔，空格开始或暂停波次，守住全部波次即可过关。',
  ],
};
