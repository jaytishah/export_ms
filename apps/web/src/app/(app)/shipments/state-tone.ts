import type { ShipmentState } from '@jahaaz/shared';

export const STATE_TONE: Record<ShipmentState, 'neutral' | 'accent' | 'ok' | 'warn'> = {
  planned: 'neutral', booked: 'accent', ready: 'accent', stuffed: 'accent', in_transit: 'accent', arrived: 'warn', delivered: 'ok', closed: 'ok',
};
