/**
 * ad-spend service (s338). Вся логика — в booking-engine/services/ad-economics.ts;
 * REST-роутов у коллекции нет намеренно: пишут скрипт Google Ads (по секрету), крон Meta и владелец.
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreService('api::ad-spend.ad-spend');
