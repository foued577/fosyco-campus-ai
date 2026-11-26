import type { Router } from 'express';
import { studentRouter } from './student.js';
import { simulationsRouter } from './simulations.js';
import { pedagogyRouter } from './pedagogy.js';
import { voiceRouter } from './voice.js';
import { systemRouter } from './system.js';

/** Routeurs métier */
export const extraRouters: [string, Router][] = [
  ['/api/student', studentRouter],
  ['/api/simulations', simulationsRouter],
  ['/api/pedagogy', pedagogyRouter],
  ['/api/voice', voiceRouter],
  ['/api/system', systemRouter],
];
