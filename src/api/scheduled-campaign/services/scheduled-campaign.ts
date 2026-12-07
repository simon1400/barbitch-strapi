/**
 * scheduled-campaign service (s323). Вся логика — в campaign/services/scheduled.ts;
 * REST-роутов у коллекции нет намеренно: только владелец через /api/campaign/scheduled.
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreService('api::scheduled-campaign.scheduled-campaign');
