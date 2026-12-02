import type { Clock } from '../../application/ports/Clock.js';

/** HEXAGONAL: adaptador secundário do relógio — o tempo real do sistema. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
