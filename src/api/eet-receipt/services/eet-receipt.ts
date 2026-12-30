/**
 * eet-receipt service. Вся логика — booking-engine/services/eet.ts. REST-роутов у коллекции нет
 * намеренно: тржбы создаёт только сервер, менять отправленное в FS нельзя.
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreService('api::eet-receipt.eet-receipt');
