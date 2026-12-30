import type { Schema, Struct } from '@strapi/strapi';

export interface AdminApiToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_tokens';
  info: {
    description: '';
    displayName: 'Api Token';
    name: 'Api Token';
    pluralName: 'api-tokens';
    singularName: 'api-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    adminPermissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::permission'
    >;
    adminUserOwner: Schema.Attribute.Relation<'manyToOne', 'admin::user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    encryptedKey: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    expiresAt: Schema.Attribute.DateTime;
    kind: Schema.Attribute.Enumeration<['content-api', 'admin']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'content-api'>;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.Enumeration<['read-only', 'full-access', 'custom']> &
      Schema.Attribute.DefaultTo<'read-only'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminApiTokenPermission extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_token_permissions';
  info: {
    description: '';
    displayName: 'API Token Permission';
    name: 'API Token Permission';
    pluralName: 'api-token-permissions';
    singularName: 'api-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminPermission extends Struct.CollectionTypeSchema {
  collectionName: 'admin_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'Permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    actionParameters: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    apiToken: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    conditions: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<[]>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::permission'> &
      Schema.Attribute.Private;
    properties: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<'manyToOne', 'admin::role'>;
    subject: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminRole extends Struct.CollectionTypeSchema {
  collectionName: 'admin_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'Role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::role'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<'manyToMany', 'admin::user'>;
  };
}

export interface AdminSession extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_sessions';
  info: {
    description: 'Session Manager storage';
    displayName: 'Session';
    name: 'Session';
    pluralName: 'sessions';
    singularName: 'session';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
    i18n: {
      localized: false;
    };
  };
  attributes: {
    absoluteExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    childId: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deviceId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::session'> &
      Schema.Attribute.Private;
    origin: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    status: Schema.Attribute.String & Schema.Attribute.Private;
    type: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_tokens';
  info: {
    description: '';
    displayName: 'Transfer Token';
    name: 'Transfer Token';
    pluralName: 'transfer-tokens';
    singularName: 'transfer-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    expiresAt: Schema.Attribute.DateTime;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferTokenPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_token_permissions';
  info: {
    description: '';
    displayName: 'Transfer Token Permission';
    name: 'Transfer Token Permission';
    pluralName: 'transfer-token-permissions';
    singularName: 'transfer-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::transfer-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminUser extends Struct.CollectionTypeSchema {
  collectionName: 'admin_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'User';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    apiTokens: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> &
      Schema.Attribute.Private;
    blocked: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    firstname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    isActive: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    lastname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::user'> &
      Schema.Attribute.Private;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    preferedLanguage: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    registrationToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    roles: Schema.Attribute.Relation<'manyToMany', 'admin::role'> &
      Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String;
  };
}

export interface ApiAdSpendAdSpend extends Struct.CollectionTypeSchema {
  collectionName: 'ad_spends';
  info: {
    description: '\u0414\u043D\u0435\u0432\u043D\u043E\u0439 \u0440\u0430\u0441\u0445\u043E\u0434 Google Ads / Meta \u0434\u043B\u044F \u00AB\u042D\u043A\u043E\u043D\u043E\u043C\u0438\u043A\u0438 \u0440\u0435\u043A\u043B\u0430\u043C\u044B\u00BB (s338). REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u043F\u0438\u0448\u0443\u0442 \u0441\u043A\u0440\u0438\u043F\u0442 Google Ads, \u043A\u0440\u043E\u043D Meta \u0438 \u0440\u0443\u0447\u043D\u043E\u0439 \u0432\u0432\u043E\u0434 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u0447\u0435\u0440\u0435\u0437 /engine (services/ad-economics.ts).';
    displayName: '\u0420\u0430\u0441\u0445\u043E\u0434 \u0440\u0435\u043A\u043B\u0430\u043C\u044B \u043F\u043E \u0434\u043D\u044F\u043C';
    pluralName: 'ad-spends';
    singularName: 'ad-spend';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    adId: Schema.Attribute.String;
    adName: Schema.Attribute.String;
    adsetName: Schema.Attribute.String;
    batchId: Schema.Attribute.String;
    campaignId: Schema.Attribute.String;
    campaignName: Schema.Attribute.String;
    clicks: Schema.Attribute.Integer;
    costKc: Schema.Attribute.Decimal & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    fetchedAt: Schema.Attribute.DateTime;
    impressions: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::ad-spend.ad-spend'
    > &
      Schema.Attribute.Private;
    platform: Schema.Attribute.Enumeration<['google', 'meta']> &
      Schema.Attribute.Required;
    platformConversions: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.Enumeration<['script', 'api', 'manual']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAddMoneyAddMoney extends Struct.CollectionTypeSchema {
  collectionName: 'add_moneys';
  info: {
    displayName: '\u0414\u043E\u043F. \u0437\u0430\u0440\u0430\u0431\u043E\u0442\u043E\u043A';
    pluralName: 'add-moneys';
    singularName: 'add-money';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    booking: Schema.Attribute.Relation<'manyToOne', 'api::booking.booking'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::add-money.add-money'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.String;
    sum: Schema.Attribute.String & Schema.Attribute.Required;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAdminUserAdminUser extends Struct.CollectionTypeSchema {
  collectionName: 'barbitch_admins';
  info: {
    description: '\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u0441 \u0434\u043E\u0441\u0442\u0443\u043F\u043E\u043C \u043A \u0430\u0434\u043C\u0438\u043D-\u043F\u0430\u043D\u0435\u043B\u0438';
    displayName: '\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B Barbitch';
    pluralName: 'admin-users';
    singularName: 'admin-user';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    isActive: Schema.Attribute.Boolean &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::admin-user.admin-user'
    > &
      Schema.Attribute.Private;
    masterPersonal: Schema.Attribute.Relation<
      'oneToOne',
      'api::personal.personal'
    >;
    password: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    personalDocId: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Enumeration<
      ['master', 'owner', 'administrator', 'manager']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'master'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
  };
}

export interface ApiArticleArticle extends Struct.CollectionTypeSchema {
  collectionName: 'articles';
  info: {
    description: '';
    displayName: '\u0422\u0435\u0445 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u044B';
    pluralName: 'articles';
    singularName: 'article';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dynamicContent: Schema.Attribute.DynamicZone<
      ['content.galery', 'content.faq', 'content.content-baner', 'content.text']
    > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::article.article'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    slug: Schema.Attribute.UID<'title'> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAvansAvans extends Struct.CollectionTypeSchema {
  collectionName: 'avanses';
  info: {
    displayName: '\u0410\u0432\u0430\u043D\u0441';
    pluralName: 'avanses';
    singularName: 'avans';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::avans.avans'> &
      Schema.Attribute.Private;
    period: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBannerBanner extends Struct.SingleTypeSchema {
  collectionName: 'banners';
  info: {
    displayName: '\u0411\u0430\u043D\u043D\u0435\u0440';
    pluralName: 'banners';
    singularName: 'banner';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    animateLine1: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    animateLine2: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    animateLine3: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    cta: Schema.Attribute.Component<'content.link', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::banner.banner'>;
    publishedAt: Schema.Attribute.DateTime;
    subtitle: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBlogPageBlogPage extends Struct.SingleTypeSchema {
  collectionName: 'blog_pages';
  info: {
    description: '';
    displayName: '\u0411\u043B\u043E\u0433 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430';
    pluralName: 'blog-pages';
    singularName: 'blog-page';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::blog-page.blog-page'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBlogPlanBlogPlan extends Struct.CollectionTypeSchema {
  collectionName: 'blog_plans';
  info: {
    displayName: 'Blog Plan';
    pluralName: 'blog-plans';
    singularName: 'blog-plan';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::blog-plan.blog-plan'
    > &
      Schema.Attribute.Private;
    month: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 12;
          min: 1;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    stage: Schema.Attribute.Enumeration<['draft', 'approved', 'completed']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'draft'>;
    topics: Schema.Attribute.Relation<
      'oneToMany',
      'api::blog-topic.blog-topic'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    year: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiBlogTopicBlogTopic extends Struct.CollectionTypeSchema {
  collectionName: 'blog_topics';
  info: {
    displayName: 'Blog Topic';
    pluralName: 'blog-topics';
    singularName: 'blog-topic';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    blog: Schema.Attribute.Relation<'oneToOne', 'api::blog.blog'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    internalLinks: Schema.Attribute.JSON;
    keywords: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::blog-topic.blog-topic'
    > &
      Schema.Attribute.Private;
    plan: Schema.Attribute.Relation<'manyToOne', 'api::blog-plan.blog-plan'>;
    publishedAt: Schema.Attribute.DateTime;
    scheduledDate: Schema.Attribute.Date;
    stage: Schema.Attribute.Enumeration<
      [
        'proposed',
        'approved',
        'rejected',
        'generating',
        'generated',
        'published',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'proposed'>;
    targetSlug: Schema.Attribute.String;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBlogBlog extends Struct.CollectionTypeSchema {
  collectionName: 'blogs';
  info: {
    description: '';
    displayName: '\u0411\u043B\u043E\u0433';
    pluralName: 'blogs';
    singularName: 'blog';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    author: Schema.Attribute.Component<'content.blog-author', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    dynamicContent: Schema.Attribute.DynamicZone<
      ['content.text', 'content.galery', 'content.content-baner', 'content.faq']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    image: Schema.Attribute.Media<'images'> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::blog.blog'>;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    season: Schema.Attribute.Enumeration<['jaro', 'podzim', 'zima']> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    slug: Schema.Attribute.UID<'title'> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    topic: Schema.Attribute.Enumeration<
      ['manikura', 'rasy', 'oboci', 'sezona']
    > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBookingLabelBookingLabel
  extends Struct.CollectionTypeSchema {
  collectionName: 'booking_labels';
  info: {
    description: '\u041A\u0430\u0441\u0442\u043E\u043C\u043D\u044B\u0435 \u043B\u0435\u0439\u0431\u043B\u044B \u0431\u0440\u043E\u043D\u0435\u0439 (\u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C admin, \u00ABSpravovat \u0161t\u00EDtky\u00BB)';
    displayName: '\u0160t\u00EDtky rezervac\u00ED';
    pluralName: 'booking-labels';
    singularName: 'booking-label';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    color: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::booking-label.booking-label'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    order: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBookingBooking extends Struct.CollectionTypeSchema {
  collectionName: 'bookings';
  info: {
    description: '\u0411\u0440\u043E\u043D\u0438 \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0439 \u0441\u0438\u0441\u0442\u0435\u043C\u044B \u0431\u0440\u043E\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F (\u0444\u0430\u0437\u0430 1 \u2014 \u0437\u0435\u0440\u043A\u0430\u043B\u043E Noona events)';
    displayName: '\u0411\u0440\u043E\u043D\u0438 (rezervace)';
    pluralName: 'bookings';
    singularName: 'booking';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    adsConversion: Schema.Attribute.JSON;
    arrived: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    attribution: Schema.Attribute.JSON;
    bsChannel: Schema.Attribute.String;
    bsGroup: Schema.Attribute.String;
    cancelledAt: Schema.Attribute.DateTime;
    cancelledBy: Schema.Attribute.String;
    cancelToken: Schema.Attribute.String;
    client: Schema.Attribute.Relation<'manyToOne', 'api::client.client'>;
    clientNameRaw: Schema.Attribute.String;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByName: Schema.Attribute.String;
    customerComment: Schema.Attribute.Text;
    date: Schema.Attribute.Date;
    discount: Schema.Attribute.JSON;
    employee: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    employeeNameRaw: Schema.Attribute.String;
    endsAt: Schema.Attribute.DateTime;
    engineEmployeeId: Schema.Attribute.String;
    internal: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    internalFor: Schema.Attribute.Relation<
      'manyToOne',
      'api::personal.personal'
    >;
    isNewClient: Schema.Attribute.Boolean;
    korekce: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    korekceOf: Schema.Attribute.Relation<'manyToOne', 'api::booking.booking'>;
    label: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::booking.booking'
    > &
      Schema.Attribute.Private;
    noonaCreatedAt: Schema.Attribute.DateTime;
    noonaEmployeeId: Schema.Attribute.String;
    noonaEventId: Schema.Attribute.String & Schema.Attribute.Unique;
    noonaStatus: Schema.Attribute.String;
    origin: Schema.Attribute.String;
    overlapAllowed: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    priceOverride: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    publishedAt: Schema.Attribute.DateTime;
    remindersSent: Schema.Attribute.JSON;
    rescheduleCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    services: Schema.Attribute.JSON;
    startsAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['active', 'checkedOut', 'cancelled', 'noshow']
    > &
      Schema.Attribute.DefaultTo<'active'>;
    totalPrice: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCalendarLogCalendarLog extends Struct.CollectionTypeSchema {
  collectionName: 'calendar_logs';
  info: {
    description: '\u0416\u0443\u0440\u043D\u0430\u043B \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0439 \u0430\u0434\u043C\u0438\u043D\u043E\u0432 \u0432 \u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u0435 (\u0441\u043E\u0437\u0434\u0430\u043D\u0438\u0435/\u043F\u0435\u0440\u0435\u043D\u043E\u0441/\u0441\u0442\u0430\u0442\u0443\u0441/\u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0431\u0440\u043E\u043D\u0435\u0439 + \u0431\u043B\u043E\u043A\u0438)';
    displayName: 'Calendar Log';
    pluralName: 'calendar-logs';
    singularName: 'calendar-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    actorName: Schema.Attribute.String;
    clientName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    details: Schema.Attribute.JSON;
    employeeName: Schema.Attribute.String;
    entityDocId: Schema.Attribute.String;
    entityType: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::calendar-log.calendar-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    summary: Schema.Attribute.Text;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCardProfitCardProfit extends Struct.CollectionTypeSchema {
  collectionName: 'card_profits';
  info: {
    displayName: '\u0414\u043E\u0445\u043E\u0434\u044B \u043D\u0430 \u043A\u0430\u0440\u0442\u0443';
    pluralName: 'card-profits';
    singularName: 'card-profit';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    extraIncome: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<0>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::card-profit.card-profit'
    > &
      Schema.Attribute.Private;
    prevExtraIncome: Schema.Attribute.BigInteger &
      Schema.Attribute.DefaultTo<0>;
    prevSum: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<0>;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCashCash extends Struct.CollectionTypeSchema {
  collectionName: 'cashs';
  info: {
    description: '';
    displayName: '\u0414\u0435\u043D\u044C\u0433\u0438';
    pluralName: 'cashs';
    singularName: 'cash';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    flow: Schema.Attribute.Component<'items.money-flow', true> &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::cash.cash'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    profit: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiChatMessageChatMessage extends Struct.CollectionTypeSchema {
  collectionName: 'chat_messages';
  info: {
    displayName: 'Chat Message';
    pluralName: 'chat-messages';
    singularName: 'chat-message';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat-message.chat-message'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sender: Schema.Attribute.Enumeration<['visitor', 'admin']> &
      Schema.Attribute.Required;
    session: Schema.Attribute.Relation<
      'manyToOne',
      'api::chat-session.chat-session'
    >;
    telegramFileId: Schema.Attribute.String;
    text: Schema.Attribute.Text;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiChatSessionChatSession extends Struct.CollectionTypeSchema {
  collectionName: 'chat_sessions';
  info: {
    displayName: 'Chat Session';
    pluralName: 'chat-sessions';
    singularName: 'chat-session';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    awayUpTo: Schema.Attribute.Integer & Schema.Attribute.Private;
    contactEmail: Schema.Attribute.String & Schema.Attribute.Private;
    contactPhone: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    lastSeenAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat-session.chat-session'
    > &
      Schema.Attribute.Private;
    messages: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat-message.chat-message'
    >;
    publishedAt: Schema.Attribute.DateTime;
    readUpTo: Schema.Attribute.Integer & Schema.Attribute.Private;
    remindedFor: Schema.Attribute.Integer & Schema.Attribute.Private;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    stage: Schema.Attribute.Enumeration<['active', 'closed']> &
      Schema.Attribute.DefaultTo<'active'>;
    telegramTopicId: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    visitorName: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'N\u00E1v\u0161t\u011Bvn\u00EDk'>;
  };
}

export interface ApiClientErrorLogClientErrorLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'client_error_logs';
  info: {
    description: 'Browser-side errors reported from client app';
    displayName: 'Client Error Log';
    pluralName: 'client-error-logs';
    singularName: 'client-error-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    count: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<1>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    environment: Schema.Attribute.Enumeration<['production', 'development']> &
      Schema.Attribute.DefaultTo<'production'>;
    errorHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    firstSeen: Schema.Attribute.DateTime;
    lastSeen: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::client-error-log.client-error-log'
    > &
      Schema.Attribute.Private;
    message: Schema.Attribute.Text & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    resolved: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sessionId: Schema.Attribute.String;
    source: Schema.Attribute.Enumeration<
      ['window-error', 'unhandled-rejection', 'react-error', 'manual']
    > &
      Schema.Attribute.DefaultTo<'window-error'>;
    stack: Schema.Attribute.Text;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    url: Schema.Attribute.String;
    userAgent: Schema.Attribute.String;
  };
}

export interface ApiClientLoginTokenClientLoginToken
  extends Struct.CollectionTypeSchema {
  collectionName: 'client_login_tokens';
  info: {
    description: '\u041E\u0434\u043D\u043E\u0440\u0430\u0437\u043E\u0432\u044B\u0435 \u0442\u043E\u043A\u0435\u043D\u044B \u0432\u0445\u043E\u0434\u0430 \u0432 \u043B\u0438\u0447\u043D\u044B\u0439 \u043A\u0430\u0431\u0438\u043D\u0435\u0442 \u043A\u043B\u0438\u0435\u043D\u0442\u0430: \u0441\u0441\u044B\u043B\u043A\u0430 + \u043A\u043E\u0434 \u0438\u0437 6 \u0446\u0438\u0444\u0440 \u0438\u0437 \u0442\u043E\u0433\u043E \u0436\u0435 \u043F\u0438\u0441\u044C\u043C\u0430 (\u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0445\u044D\u0448\u0438, TTL 15 \u043C\u0438\u043D)';
    displayName: 'Login-\u0442\u043E\u043A\u0435\u043D\u044B \u043A\u0430\u0431\u0438\u043D\u0435\u0442\u0430 (\u043A\u043B\u0438\u0435\u043D\u0442\u044B)';
    pluralName: 'client-login-tokens';
    singularName: 'client-login-token';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    client: Schema.Attribute.Relation<'manyToOne', 'api::client.client'>;
    codeAttempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    codeHash: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.String;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::client-login-token.client-login-token'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    tokenHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usedAt: Schema.Attribute.DateTime;
  };
}

export interface ApiClientMergeLogClientMergeLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'client_merge_logs';
  info: {
    description: '\u0410\u0443\u0434\u0438\u0442 \u043C\u043E\u0434\u0443\u043B\u044F \u00AB\u0414\u0443\u0431\u043B\u0438 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432\u00BB: \u0441\u043B\u0438\u044F\u043D\u0438\u044F \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A, \u043F\u043E\u043C\u0435\u0442\u043A\u0438 \u00AB\u043D\u0435 \u0434\u0443\u0431\u043B\u0438\u00BB, \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F \u0431\u043B\u044D\u043A\u043B\u0438\u0441\u0442\u0430. \u0421\u043B\u0438\u044F\u043D\u0438\u0435 \u043D\u0435\u043E\u0431\u0440\u0430\u0442\u0438\u043C\u043E \u2014 \u0432 details \u043B\u0435\u0436\u0438\u0442 \u043F\u043E\u043B\u043D\u044B\u0439 \u0441\u043D\u0438\u043C\u043E\u043A \u0443\u0434\u0430\u043B\u0451\u043D\u043D\u044B\u0445 \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A (\u0438\u043C\u044F/\u0442\u0435\u043B\u0435\u0444\u043E\u043D/e-mail/noonaCustomerId) \u043D\u0430 \u0441\u043B\u0443\u0447\u0430\u0439 \u0440\u0443\u0447\u043D\u043E\u0433\u043E \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.';
    displayName: 'Client merge logs';
    pluralName: 'client-merge-logs';
    singularName: 'client-merge-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.Enumeration<
      ['merge', 'ignore', 'unignore', 'blacklist']
    > &
      Schema.Attribute.Required;
    actorName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    details: Schema.Attribute.JSON;
    groupKey: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::client-merge-log.client-merge-log'
    > &
      Schema.Attribute.Private;
    mergedDocIds: Schema.Attribute.JSON;
    primaryDocId: Schema.Attribute.String;
    primaryName: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiClientClient extends Struct.CollectionTypeSchema {
  collectionName: 'clients';
  info: {
    description: '\u0411\u0430\u0437\u0430 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432 \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0439 \u0441\u0438\u0441\u0442\u0435\u043C\u044B \u0431\u0440\u043E\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F (\u0444\u0430\u0437\u0430 1 \u2014 \u0437\u0435\u0440\u043A\u0430\u043B\u043E Noona customers)';
    displayName: '\u041A\u043B\u0438\u0435\u043D\u0442\u044B (rezervace)';
    pluralName: 'clients';
    singularName: 'client';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    birthday: Schema.Attribute.Date;
    blacklisted: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    blacklistReason: Schema.Attribute.Text;
    bookings: Schema.Attribute.Relation<'oneToMany', 'api::booking.booking'>;
    cabinetLastLoginAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.String;
    emailVerifiedAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::client.client'
    > &
      Schema.Attribute.Private;
    marketingConsent: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    marketingConsentAt: Schema.Attribute.DateTime;
    marketingNotice: Schema.Attribute.JSON;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    noonaCustomerId: Schema.Attribute.String & Schema.Attribute.Unique;
    notes: Schema.Attribute.Text;
    phone: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    reminderOptOut: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    source: Schema.Attribute.Enumeration<['import', 'site', 'admin']> &
      Schema.Attribute.DefaultTo<'import'>;
    tags: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiComebackReminderLogComebackReminderLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'comeback_reminder_logs';
  info: {
    description: '\u041B\u043E\u0433 \u0430\u0432\u0442\u043E\u043D\u0430\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u0439 \u00AB\u043F\u043E\u0440\u0430 \u0437\u0430\u043F\u0438\u0441\u0430\u0442\u044C\u0441\u044F \u0441\u043D\u043E\u0432\u0430\u00BB (~25 \u0434\u043D\u0435\u0439 \u043F\u043E\u0441\u043B\u0435 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0433\u043E \u0432\u0438\u0437\u0438\u0442\u0430). \u041E\u0434\u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u044C = \u043E\u0434\u043D\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043D\u043E\u0435 \u043F\u0438\u0441\u044C\u043C\u043E. \u041A\u043B\u044E\u0447 \u0434\u0435\u0434\u0443\u043F\u043B\u0438\u043A\u0430\u0446\u0438\u0438: clientDocId + lastVisitDate \u2014 \u043D\u0430 \u043E\u0434\u0438\u043D \u0432\u0438\u0437\u0438\u0442 \u043A\u043B\u0438\u0435\u043D\u0442 \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442 \u043C\u0430\u043A\u0441\u0438\u043C\u0443\u043C \u043E\u0434\u043D\u043E \u043D\u0430\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u0435.';
    displayName: 'Comeback reminder logs';
    pluralName: 'comeback-reminder-logs';
    singularName: 'comeback-reminder-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bookingDocId: Schema.Attribute.String;
    clientDocId: Schema.Attribute.String & Schema.Attribute.Required;
    clientName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.String;
    lastVisitDate: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::comeback-reminder-log.comeback-reminder-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sentAt: Schema.Attribute.DateTime;
    serviceDocId: Schema.Attribute.String;
    serviceTitle: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiContactContact extends Struct.SingleTypeSchema {
  collectionName: 'contacts';
  info: {
    description: '';
    displayName: '\u041A\u043E\u043D\u0442\u0430\u043A\u0442';
    pluralName: 'contacts';
    singularName: 'contact';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    address: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    content: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    howToGetThere: Schema.Attribute.Text &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    linkToMap: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    linkToReserve: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::contact.contact'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    openHours: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    openHoursShort: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    phone: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    socItems: Schema.Attribute.Component<'items.soc-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCostCashSkipCostCashSkip
  extends Struct.CollectionTypeSchema {
  collectionName: 'cost_cash_skips';
  info: {
    description: '\u0421\u0432\u0435\u0440\u043A\u0430 \u043A\u0430\u0441\u0441\u044B \u0441 \u0437\u0430\u0442\u0440\u0430\u0442\u0430\u043C\u0438 (s238): \u0441\u0442\u0440\u043E\u043A\u0430 \u0440\u0430\u0441\u0445\u043E\u0434\u0430 \u043A\u0430\u0441\u0441\u044B (cash.flow), \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u043D\u0430\u044F \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0441\u0442\u0432\u043E\u043C \u00AB\u044D\u0442\u043E \u043D\u0435 \u0437\u0430\u0442\u0440\u0430\u0442\u0430\u00BB (\u0438\u0437\u044A\u044F\u0442\u0438\u0435, \u0440\u0430\u0437\u043C\u0435\u043D). key \u2014 \u0434\u0435\u043D\u044C|\u0441\u0443\u043C\u043C\u0430|\u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439|\u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u0432\u0442\u043E\u0440\u0430. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/costs/cash-check';
    displayName: '\u0417\u0430\u0442\u0440\u0430\u0442\u044B \u2014 \u043D\u0435 \u0437\u0430\u0442\u0440\u0430\u0442\u0430 \u0438\u0437 \u043A\u0430\u0441\u0441\u044B';
    pluralName: 'cost-cash-skips';
    singularName: 'cost-cash-skip';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    key: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::cost-cash-skip.cost-cash-skip'
    > &
      Schema.Attribute.Private;
    markedBy: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCostFileCostFile extends Struct.CollectionTypeSchema {
  collectionName: 'cost_files';
  info: {
    description: '\u0427\u0435\u043A \u0437\u0430\u0442\u0440\u0430\u0442\u044B \u2014 \u0444\u043E\u0442\u043E \u0438\u043B\u0438 PDF (s237). \u0421\u0430\u043C \u0444\u0430\u0439\u043B \u2014 \u0432 \u0437\u0430\u043A\u0440\u044B\u0442\u043E\u043C \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0435 COST_FILES_DIR \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 (storedName), \u043D\u0435 \u0432 \u043C\u0435\u0434\u0438\u0430\u0442\u0435\u043A\u0435 \u0438 \u043D\u0435 \u043D\u0430 CDN. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/costs (\u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0441\u0442\u0432\u043E)';
    displayName: '\u0417\u0430\u0442\u0440\u0430\u0442\u044B \u2014 \u0447\u0435\u043A';
    pluralName: 'cost-files';
    singularName: 'cost-file';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    costDocId: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    fileName: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::cost-file.cost-file'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    requestDocId: Schema.Attribute.String;
    size: Schema.Attribute.Integer;
    storedName: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploadedBy: Schema.Attribute.String;
  };
}

export interface ApiCostRequestCostRequest extends Struct.CollectionTypeSchema {
  collectionName: 'cost_requests';
  info: {
    description: '\u0417\u0430\u043F\u0440\u043E\u0441 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0449\u0435\u0439 \u043D\u0430 \u043F\u0440\u0430\u0432\u043A\u0443 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0437\u0430\u0442\u0440\u0430\u0442\u044B; \u043F\u0440\u0438\u043C\u0435\u043D\u044F\u0435\u0442 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446 (s236). s252: `create` \u2014 \u043D\u043E\u0432\u0430\u044F \u0437\u0430\u0442\u0440\u0430\u0442\u0430 \u0441\u043E \u0441\u043A\u043B\u0430\u0434\u0430 (\u043F\u0440\u0438\u0445\u043E\u0434 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430), \u0434\u0432\u0443\u0445\u0441\u0442\u0443\u043F\u0435\u043D\u0447\u0430\u0442\u043E\u0435 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 `stage` manager \u2192 owner. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/costs';
    displayName: '\u0417\u0430\u0442\u0440\u0430\u0442\u044B \u2014 \u0437\u0430\u043F\u0440\u043E\u0441 \u043D\u0430 \u043F\u0440\u0430\u0432\u043A\u0443';
    pluralName: 'cost-requests';
    singularName: 'cost-request';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.Enumeration<
      ['edit', 'delete', 'file_delete', 'create']
    >;
    baseUpdatedAt: Schema.Attribute.DateTime;
    before: Schema.Attribute.JSON;
    changes: Schema.Attribute.JSON;
    costDocId: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    decidedAt: Schema.Attribute.DateTime;
    decidedBy: Schema.Attribute.String;
    decisionNote: Schema.Attribute.Text;
    fileId: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::cost-request.cost-request'
    > &
      Schema.Attribute.Private;
    managerApprovedAt: Schema.Attribute.DateTime;
    managerApprovedBy: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    requestedBy: Schema.Attribute.String;
    requestedById: Schema.Attribute.Integer;
    source: Schema.Attribute.String;
    sourceDocId: Schema.Attribute.String;
    stage: Schema.Attribute.Enumeration<['manager', 'owner']>;
    status: Schema.Attribute.Enumeration<
      ['pending', 'approved', 'rejected', 'cancelled']
    > &
      Schema.Attribute.DefaultTo<'pending'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCostCost extends Struct.CollectionTypeSchema {
  collectionName: 'costs';
  info: {
    description: '';
    displayName: '\u0417\u0430\u0442\u0440\u0430\u0442\u044B';
    pluralName: 'costs';
    singularName: 'cost';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    author: Schema.Attribute.String;
    category: Schema.Attribute.Enumeration<
      [
        '\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433',
        '\u041C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u044B',
        '\u041E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u0435',
        '\u0423\u0441\u043B\u0443\u0433\u0438',
        '\u041A\u043E\u043C\u043C\u0443\u043D\u0430\u043B\u044C\u043D\u044B\u0435',
        '\u041F\u0435\u0440\u0441\u043E\u043D\u0430\u043B',
        '\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B',
        '\u0418\u043D\u0442\u0435\u0440\u044C\u0435\u0440',
        '\u041E\u043F\u0442\u043E\u0432\u044B\u0435 \u0437\u0430\u043A\u0443\u043F\u043A\u0438',
        '\u0414\u0440\u0443\u0433\u043E\u0435',
      ]
    > &
      Schema.Attribute.Required;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::cost.cost'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    noDph: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    payment: Schema.Attribute.Enumeration<
      ['card', 'cash', 'transfer', 'owner']
    >;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiEetReceiptEetReceipt extends Struct.CollectionTypeSchema {
  collectionName: 'eet_receipts';
  info: {
    description: 'Zpr\u00E1vy odeslan\u00E9 do EET 2.0 (docs/eet/EET_PLAN.md). Ru\u010Dn\u011B nem\u011Bnit ani nemazat: oprava = z\u00E1porn\u00E1 tr\u017Eba z administrace. \u010C\u00E1stky v hal\u00E9\u0159\u00EDch. liveKey = platn\u00E1 tr\u017Eba zdroje (pr\u00E1zdn\u00E9 = stornovan\u00E1 / nahrazen\u00E1). EI\u010C zde nen\u00ED \u2014 jen kl\u00ED\u010D pl\u00E1tce.';
    displayName: 'EET tr\u017Eby';
    pluralName: 'eet-receipts';
    singularName: 'eet-receipt';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    actor: Schema.Attribute.String;
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    celkHal: Schema.Attribute.Integer & Schema.Attribute.Required;
    cerpHal: Schema.Attribute.Integer;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    datTrzby: Schema.Attribute.DateTime & Schema.Attribute.Required;
    eetStatus: Schema.Attribute.Enumeration<
      ['pending', 'sent', 'rejected', 'skipped']
    > &
      Schema.Attribute.Required;
    env: Schema.Attribute.Enumeration<['playground', 'production']> &
      Schema.Attribute.Required;
    firstTriedAt: Schema.Attribute.DateTime;
    idJednotky: Schema.Attribute.String;
    idPokl: Schema.Attribute.String;
    kind: Schema.Attribute.Enumeration<['visit', 'voucher_sale', 'storno']> &
      Schema.Attribute.Required;
    label: Schema.Attribute.String;
    lastError: Schema.Attribute.String;
    lastErrorCode: Schema.Attribute.Integer;
    lastTriedAt: Schema.Attribute.DateTime;
    lastUuid: Schema.Attribute.String;
    liveKey: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::eet-receipt.eet-receipt'
    > &
      Schema.Attribute.Private;
    lockedUntil: Schema.Attribute.DateTime;
    notifiedAt: Schema.Attribute.DateTime;
    payerKey: Schema.Attribute.String;
    payMethod: Schema.Attribute.Enumeration<['cash', 'card']>;
    pok: Schema.Attribute.String;
    poradCis: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    sentAt: Schema.Attribute.DateTime;
    sourceDate: Schema.Attribute.Date;
    sourceDocId: Schema.Attribute.String & Schema.Attribute.Required;
    sourceType: Schema.Attribute.Enumeration<['visit', 'voucher']> &
      Schema.Attribute.Required;
    stornoOf: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    urcenoHal: Schema.Attribute.Integer;
    warnings: Schema.Attribute.JSON;
  };
}

export interface ApiEmailCampaignLogEmailCampaignLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'email_campaign_logs';
  info: {
    description: '\u041B\u043E\u0433 \u043C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433\u043E\u0432\u044B\u0445 \u0440\u0430\u0441\u0441\u044B\u043B\u043E\u043A (\u043E\u0434\u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u044C = \u043E\u0434\u043D\u0430 \u043A\u0430\u043C\u043F\u0430\u043D\u0438\u044F). \u0414\u043B\u044F \u0437\u0430\u0449\u0438\u0442\u044B \u043E\u0442 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0442\u0435\u043C \u0436\u0435 \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C.';
    displayName: 'Email campaign logs';
    pluralName: 'email-campaign-logs';
    singularName: 'email-campaign-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    count: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    filters: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::email-campaign-log.email-campaign-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    recipients: Schema.Attribute.JSON;
    source: Schema.Attribute.String;
    subject: Schema.Attribute.String;
    template: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiExtraProfitExtraProfit extends Struct.CollectionTypeSchema {
  collectionName: 'extra_profits';
  info: {
    description: '';
    displayName: '\u0414\u043E\u043F. \u043F\u0440\u0438\u0431\u044B\u043B\u044C';
    pluralName: 'extra-profits';
    singularName: 'extra-profit';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.Text & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::extra-profit.extra-profit'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiFirmInquiryFirmInquiry extends Struct.CollectionTypeSchema {
  collectionName: 'firm_inquiries';
  info: {
    description: 'Popt\u00E1vka firemn\u00EDch voucher\u016F z barbitch.cz/firemni-vouchery (s274). REST-rout\u016F nen\u00ED: z\u00E1pis \u2014 ve\u0159ejn\u00E1 ru\u010Dka POST /api/engine/firm-inquiries, \u010Dten\u00ED a stav \u2014 /engine/admin/firm-inquiries (veden\u00ED). Logo \u2014 v zav\u0159en\u00E9m adres\u00E1\u0159i FIRM_FILES_DIR (storedName).';
    displayName: 'Firemn\u00ED popt\u00E1vky voucher\u016F';
    pluralName: 'firm-inquiries';
    singularName: 'firm-inquiry';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    adminNote: Schema.Attribute.Text;
    company: Schema.Attribute.String & Schema.Attribute.Required;
    count: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email & Schema.Attribute.Required;
    ico: Schema.Attribute.String;
    inquiryStatus: Schema.Attribute.Enumeration<
      ['new', 'contacted', 'offer', 'won', 'lost']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'new'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::firm-inquiry.firm-inquiry'
    > &
      Schema.Attribute.Private;
    logoMime: Schema.Attribute.String;
    logoName: Schema.Attribute.String;
    logoSize: Schema.Attribute.Integer;
    logoStoredName: Schema.Attribute.String & Schema.Attribute.Private;
    note: Schema.Attribute.Text;
    person: Schema.Attribute.String & Schema.Attribute.Required;
    phone: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    updatedByName: Schema.Attribute.String;
    value: Schema.Attribute.String;
  };
}

export interface ApiGoogleReviewGoogleReview
  extends Struct.CollectionTypeSchema {
  collectionName: 'google_reviews';
  info: {
    description: 'Google reviews synced from Places API';
    displayName: 'Google Reviews';
    pluralName: 'google-reviews';
    singularName: 'google-review';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    googleReviewId: Schema.Attribute.String & Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::google-review.google-review'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    rating: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 5;
          min: 1;
        },
        number
      >;
    reviewDate: Schema.Attribute.String;
    reviewerName: Schema.Attribute.String & Schema.Attribute.Required;
    reviewerPhoto: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiHomepageHomepage extends Struct.SingleTypeSchema {
  collectionName: 'homepages';
  info: {
    description: '';
    displayName: '\u0413\u043B\u0430\u0432\u043D\u0430\u044F';
    pluralName: 'homepages';
    singularName: 'homepage';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    aboutTitle: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    aboutUs: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    faq: Schema.Attribute.Component<'content.faq-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    galery: Schema.Attribute.Media<'images' | 'videos', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    galleryItems: Schema.Attribute.Component<'content.galery-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    heroImage: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    heroImageMobile: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    lead: Schema.Attribute.Text &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::homepage.homepage'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    seoTitle: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 90;
      }>;
    servicesTitle: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    whyItems: Schema.Attribute.Component<'content.why-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
  };
}

export interface ApiLoyaltyTransactionLoyaltyTransaction
  extends Struct.CollectionTypeSchema {
  collectionName: 'loyalty_transactions';
  info: {
    description: '\u041A\u043E\u043F\u0438\u043B\u043A\u0430 bitchcard: \u00B1K\u010D per \u043A\u043B\u0438\u0435\u043D\u0442. \u0411\u0430\u043B\u0430\u043D\u0441 \u0433\u043E\u0434\u0430 = \u03A3 delta \u043F\u043E cardYear; \u043D\u0430\u043A\u043B\u0435\u0439\u043A\u0438 = floor(\u0431\u0430\u043B\u0430\u043D\u0441/1000)';
    displayName: '\u041B\u043E\u044F\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u2014 \u0442\u0440\u0430\u043D\u0437\u0430\u043A\u0446\u0438\u0438 (bitchcard)';
    pluralName: 'loyalty-transactions';
    singularName: 'loyalty-transaction';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bookingDocId: Schema.Attribute.String & Schema.Attribute.Unique;
    cardYear: Schema.Attribute.Integer & Schema.Attribute.Required;
    client: Schema.Attribute.Relation<'manyToOne', 'api::client.client'>;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByName: Schema.Attribute.String;
    delta: Schema.Attribute.Integer & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::loyalty-transaction.loyalty-transaction'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Enumeration<
      ['visit', 'manual', 'signup', 'referral']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'visit'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMasterScheduleMasterSchedule
  extends Struct.CollectionTypeSchema {
  collectionName: 'master_schedules';
  info: {
    description: '\u041F\u043B\u0430\u043D\u043E\u0432\u044B\u0439 \u0433\u0440\u0430\u0444\u0438\u043A \u043C\u0430\u0441\u0442\u0435\u0440\u0430 (s218): \u0448\u0430\u0431\u043B\u043E\u043D \u043D\u0435\u0434\u0435\u043B\u0438 + \u0438\u0441\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u043F\u043E \u0434\u0430\u0442\u0430\u043C + \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432. \u041C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u0438\u0437\u0443\u0435\u0442\u0441\u044F \u0431\u043B\u043E\u043A\u0430\u043C\u0438 own|plan| \u2014 \u043F\u0440\u0430\u0432\u0438\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0438\u0437 \u0430\u0434\u043C\u0438\u043D\u043A\u0438 (/schedule)';
    displayName: '\u0413\u0440\u0430\u0444\u0438\u043A \u043C\u0430\u0441\u0442\u0435\u0440\u0430';
    pluralName: 'master-schedules';
    singularName: 'master-schedule';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::master-schedule.master-schedule'
    > &
      Schema.Attribute.Private;
    overrides: Schema.Attribute.JSON;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    requestPushes: Schema.Attribute.JSON;
    requests: Schema.Attribute.JSON;
    templates: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiNavigationNavigation extends Struct.SingleTypeSchema {
  collectionName: 'navigations';
  info: {
    description: '';
    displayName: '\u041D\u0430\u0432\u0438\u0433\u0430\u0446\u0438\u044F';
    pluralName: 'navigations';
    singularName: 'navigation';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    leftNav: Schema.Attribute.Component<'items.nav-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::navigation.navigation'
    >;
    publishedAt: Schema.Attribute.DateTime;
    rightNav: Schema.Attribute.Component<'items.nav-item', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiNoteNote extends Struct.CollectionTypeSchema {
  collectionName: 'notes';
  info: {
    description: '';
    displayName: '\u0417\u0430\u043C\u0435\u0442\u043A\u0438';
    pluralName: 'notes';
    singularName: 'note';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::note.note'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    text: Schema.Attribute.RichText &
      Schema.Attribute.Required &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      >;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiOfferOffer extends Struct.CollectionTypeSchema {
  collectionName: 'offerings';
  info: {
    displayName: '\u0423\u0441\u043B\u0443\u0433\u0438';
    pluralName: 'offerings';
    singularName: 'offer';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
    i18n: {
      localized: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::offer.offer'>;
    offerRendered: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-provided.service-provided'
    >;
    price: Schema.Attribute.Float &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    service: Schema.Attribute.Relation<'manyToOne', 'api::service.service'>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiOwnerTaskFileOwnerTaskFile
  extends Struct.CollectionTypeSchema {
  collectionName: 'owner_task_files';
  info: {
    description: '\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043F\u043E\u0440\u0443\u0447\u0435\u043D\u0438\u044F \u2014 \u0444\u043E\u0442\u043E \u0438\u043B\u0438 PDF (s240). \u0421\u0430\u043C \u0444\u0430\u0439\u043B \u2014 \u0432 \u0437\u0430\u043A\u0440\u044B\u0442\u043E\u043C \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0435 TASK_FILES_DIR \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 (storedName), \u043D\u0435 \u0432 \u043C\u0435\u0434\u0438\u0430\u0442\u0435\u043A\u0435 \u0438 \u043D\u0435 \u043D\u0430 CDN. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/tasks';
    displayName: '\u00DAkol \u2014 p\u0159\u00EDloha';
    pluralName: 'owner-task-files';
    singularName: 'owner-task-file';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    fileName: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::owner-task-file.owner-task-file'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    size: Schema.Attribute.Integer;
    storedName: Schema.Attribute.String & Schema.Attribute.Private;
    taskDocId: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploadedBy: Schema.Attribute.String;
    uploadedRole: Schema.Attribute.String;
  };
}

export interface ApiOwnerTaskOwnerTask extends Struct.CollectionTypeSchema {
  collectionName: 'owner_tasks';
  info: {
    description: '\u041F\u043E\u0440\u0443\u0447\u0435\u043D\u0438\u0435 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0449\u0435\u0439 (s240, \u00ABV\u00FDkaz pr\u00E1ce\u00BB \u0424\u0430\u0437\u0430 3); s246 \u2014 \u0438 \u0437\u0430\u0434\u0430\u0447\u0438 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0449\u0435\u0439 \u0441\u0435\u0431\u0435/\u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0443 (assignee, createdByRole); s262 \u2014 \u0437\u0430\u0434\u0430\u0447\u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430\u043C (assignee administrator, personal \u043F\u0443\u0441\u0442 = \u0432\u0441\u0435\u043C); s265 \u2014 \u0437\u0430\u0434\u0430\u0447\u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043A\u0438 \u043A\u043E\u043B\u043B\u0435\u0433\u0435 (createdByRole administrator), \u043F\u0435\u0440\u0435\u0434\u0430\u0447\u0430 (handover). REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/tasks';
    displayName: '\u00DAkol od majitele';
    pluralName: 'owner-tasks';
    singularName: 'owner-task';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    assignee: Schema.Attribute.Enumeration<
      ['manager', 'owner', 'administrator']
    > &
      Schema.Attribute.DefaultTo<'manager'>;
    closedAt: Schema.Attribute.DateTime;
    closedBy: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByAccountId: Schema.Attribute.Integer;
    createdByName: Schema.Attribute.String;
    createdByRole: Schema.Attribute.Enumeration<
      ['owner', 'manager', 'administrator']
    > &
      Schema.Attribute.DefaultTo<'owner'>;
    description: Schema.Attribute.Text;
    doneAt: Schema.Attribute.DateTime;
    dueDate: Schema.Attribute.Date;
    events: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::owner-task.owner-task'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    priority: Schema.Attribute.Enumeration<['normal', 'urgent']> &
      Schema.Attribute.DefaultTo<'normal'>;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.String;
    status: Schema.Attribute.Enumeration<
      ['open', 'done', 'accepted', 'cancelled']
    > &
      Schema.Attribute.DefaultTo<'open'>;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiPayrollPayroll extends Struct.CollectionTypeSchema {
  collectionName: 'payrolls';
  info: {
    description: '';
    displayName: '\u0421\u043F\u0438\u0441\u044B\u0432\u0430\u043D\u0438\u0435 \u0441 \u0437\u0430\u0440\u043F\u043B\u0430\u0442\u044B';
    pluralName: 'payrolls';
    singularName: 'payroll';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    booking: Schema.Attribute.Relation<'manyToOne', 'api::booking.booking'>;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::payroll.payroll'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.String;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPenaltyPenalty extends Struct.CollectionTypeSchema {
  collectionName: 'penalties';
  info: {
    description: '';
    displayName: '\u0428\u0442\u0440\u0430\u0444\u044B';
    pluralName: 'penalties';
    singularName: 'penalty';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::penalty.penalty'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPersonalPersonal extends Struct.CollectionTypeSchema {
  collectionName: 'personals';
  info: {
    description: '';
    displayName: '\u041F\u0435\u0440\u0441\u043E\u043D\u0430\u043B';
    pluralName: 'personals';
    singularName: 'personal';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    addMoneys: Schema.Attribute.Relation<
      'oneToMany',
      'api::add-money.add-money'
    >;
    advances: Schema.Attribute.Relation<'oneToMany', 'api::avans.avans'>;
    alsoMaster: Schema.Attribute.Boolean &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<false>;
    bookingPriority: Schema.Attribute.Integer &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<0>;
    calendarOrder: Schema.Attribute.Integer &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<0>;
    contracts: Schema.Attribute.Component<'items.contracts', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dualRole: Schema.Attribute.Enumeration<['yes']> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    dualRoleUntil: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    excessThreshold: Schema.Attribute.Integer &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<0>;
    hiredAt: Schema.Attribute.Date &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    isActive: Schema.Attribute.Boolean &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<true>;
    leftAt: Schema.Attribute.Date &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::personal.personal'
    >;
    managerSince: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    managerUntil: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    money: Schema.Attribute.Relation<'oneToMany', 'api::cash.cash'>;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    noonaEmployeeId: Schema.Attribute.String &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    offersDone: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-provided.service-provided'
    >;
    oficial: Schema.Attribute.Component<'content.oficial-data', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    onboarding: Schema.Attribute.JSON &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    onlineBooking: Schema.Attribute.Boolean &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<true>;
    payroll: Schema.Attribute.Relation<'oneToMany', 'api::payroll.payroll'>;
    penalties: Schema.Attribute.Relation<'oneToMany', 'api::penalty.penalty'>;
    photo: Schema.Attribute.Media<'images'> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    position: Schema.Attribute.Enumeration<
      ['administrator', 'master', 'manager']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<'master'>;
    privateErasedAt: Schema.Attribute.DateTime &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }>;
    publicNote: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    ratePercent: Schema.Attribute.Integer &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    rates: Schema.Attribute.Component<'items.rates', true> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    service: Schema.Attribute.Relation<'manyToOne', 'api::service.service'>;
    services: Schema.Attribute.Relation<
      'manyToMany',
      'api::salon-service.salon-service'
    >;
    showOnHomepage: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    taxes: Schema.Attribute.Relation<'oneToMany', 'api::tax.tax'>;
    tier: Schema.Attribute.Enumeration<['senior', 'junior']> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: false;
        };
      }> &
      Schema.Attribute.DefaultTo<'senior'>;
    timeOffs: Schema.Attribute.Relation<'oneToMany', 'api::time-off.time-off'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    work_time: Schema.Attribute.Relation<
      'oneToMany',
      'api::work-time.work-time'
    >;
  };
}

export interface ApiPricelistPagePricelistPage extends Struct.SingleTypeSchema {
  collectionName: 'pricelist_pages';
  info: {
    description: '';
    displayName: '\u0426\u0435\u043D\u043D\u0438\u043A \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430';
    pluralName: 'pricelist-pages';
    singularName: 'pricelist-page';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    contentText: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dynamicContent: Schema.Attribute.DynamicZone<
      ['content.galery', 'content.faq', 'content.content-baner', 'content.text']
    > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::pricelist-page.pricelist-page'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    publishedAt: Schema.Attribute.DateTime;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPushSubscriptionPushSubscription
  extends Struct.CollectionTypeSchema {
  collectionName: 'push_subscriptions';
  info: {
    description: 'Web Push \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432 \u043C\u0430\u0441\u0442\u0435\u0440\u043E\u0432 (PWA) \u2014 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043E \u0431\u0440\u043E\u043D\u044F\u0445';
    displayName: 'Push \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438 (\u043C\u0430\u0441\u0442\u0435\u0440\u0430)';
    pluralName: 'push-subscriptions';
    singularName: 'push-subscription';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    auth: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    employeeName: Schema.Attribute.String;
    endpoint: Schema.Attribute.Text & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::push-subscription.push-subscription'
    > &
      Schema.Attribute.Private;
    p256dh: Schema.Attribute.String;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userAgent: Schema.Attribute.String;
  };
}

export interface ApiQrPayQrPay extends Struct.CollectionTypeSchema {
  collectionName: 'qr_pays';
  info: {
    displayName: 'QR \u043F\u043B\u0430\u0442\u0435\u0436\u0438';
    pluralName: 'qr-pays';
    singularName: 'qr-pay';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::qr-pay.qr-pay'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRedemptionRedemption extends Struct.CollectionTypeSchema {
  collectionName: 'redemptions';
  info: {
    description: '\u0414\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442\u044B\u0435 \u043D\u0430\u0433\u0440\u0430\u0434\u044B bitchcard: available \u2192 used/expired. \u0423\u043D\u0438\u043A\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C client+reward+cardYear (app-level)';
    displayName: '\u041B\u043E\u044F\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u2014 \u043F\u043E\u0433\u0430\u0448\u0435\u043D\u0438\u044F (redemption)';
    pluralName: 'redemptions';
    singularName: 'redemption';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    cardYear: Schema.Attribute.Integer & Schema.Attribute.Required;
    client: Schema.Attribute.Relation<'manyToOne', 'api::client.client'>;
    code: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    discountKc: Schema.Attribute.Integer;
    expiresAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::redemption.redemption'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reward: Schema.Attribute.Relation<'manyToOne', 'api::reward.reward'>;
    status: Schema.Attribute.Enumeration<['available', 'used', 'expired']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'available'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usedInBookingDocId: Schema.Attribute.String;
  };
}

export interface ApiReviewRequestLogReviewRequestLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'review_request_logs';
  info: {
    description: '\u041B\u043E\u0433 \u043F\u0438\u0441\u0435\u043C-\u043F\u0440\u043E\u0441\u044C\u0431 \u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u043E\u0442\u0437\u044B\u0432 \u043D\u0430 Google (\u0447\u0435\u0440\u0435\u0437 \u0434\u0435\u043D\u044C \u043F\u043E\u0441\u043B\u0435 \u0432\u0438\u0437\u0438\u0442\u0430, \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E\u0441\u0442\u043E\u044F\u043D\u043D\u044B\u043C \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C). \u041E\u0434\u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u044C = \u043E\u0434\u043D\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043D\u043E\u0435 \u043F\u0438\u0441\u044C\u043C\u043E. \u041A\u043B\u044E\u0447 \u0434\u0435\u0434\u0443\u043F\u043B\u0438\u043A\u0430\u0446\u0438\u0438: clientDocId \u2014 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E \u043F\u0440\u043E\u0441\u0438\u043C \u043D\u0435 \u0440\u0430\u043D\u044C\u0448\u0435 \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 REVIEW_REQUEST_COOLDOWN_DAYS (\u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E 365 \u0434\u043D\u0435\u0439).';
    displayName: 'Review request logs';
    pluralName: 'review-request-logs';
    singularName: 'review-request-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bookingDocId: Schema.Attribute.String;
    clientDocId: Schema.Attribute.String & Schema.Attribute.Required;
    clientName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.String;
    employeeName: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::review-request-log.review-request-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sentAt: Schema.Attribute.DateTime;
    serviceTitle: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    visitCount: Schema.Attribute.Integer;
    visitDate: Schema.Attribute.Date;
  };
}

export interface ApiRewardReward extends Struct.CollectionTypeSchema {
  collectionName: 'rewards';
  info: {
    description: '\u0421\u0442\u0443\u043F\u0435\u043D\u0438 \u0442\u0440\u0435\u043A\u0430 bitchcard: \u043F\u043E\u0440\u043E\u0433 \u2192 \u0441\u043A\u0438\u0434\u043A\u0430/\u0444\u0438\u043A\u0441. thresholdKc = \u043D\u0430\u043A\u043B\u0435\u0439\u043A\u0438 \u00D7 1000 (3000 = 3 \u043D\u0430\u043A\u043B\u0435\u0439\u043A\u0438) \u0438 \u0441 2027 \u041D\u0415 \u043C\u0435\u043D\u044F\u0435\u0442\u0441\u044F: \u0440\u0435\u0430\u043B\u044C\u043D\u044B\u0439 \u043F\u043E\u0440\u043E\u0433 \u0433\u043E\u0434\u0430 \u0441\u0447\u0438\u0442\u0430\u0435\u0442 utils/loyalty-rules.ts (\u0441 1.1.2027 \u043D\u0430\u043A\u043B\u0435\u0439\u043A\u0430 \u0437\u0430 2 000 K\u010D)';
    displayName: '\u041B\u043E\u044F\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u2014 \u043D\u0430\u0433\u0440\u0430\u0434\u044B (\u0442\u0440\u0435\u043A bitchcard)';
    pluralName: 'rewards';
    singularName: 'reward';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    discountType: Schema.Attribute.Enumeration<
      ['percent', 'fixed', 'voucher']
    > &
      Schema.Attribute.Required;
    discountValue: Schema.Attribute.Integer & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward'
    > &
      Schema.Attribute.Private;
    order: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    publishedAt: Schema.Attribute.DateTime;
    thresholdKc: Schema.Attribute.Integer & Schema.Attribute.Required;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSalarySalary extends Struct.CollectionTypeSchema {
  collectionName: 'salaries';
  info: {
    displayName: '\u0417\u0430\u0440\u043F\u043B\u0430\u0442\u044B';
    pluralName: 'salaries';
    singularName: 'salary';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.RichText;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::salary.salary'
    > &
      Schema.Attribute.Private;
    period: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    personal: Schema.Attribute.Relation<'oneToOne', 'api::personal.personal'> &
      Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSalonHourSalonHour extends Struct.CollectionTypeSchema {
  collectionName: 'salon_hours';
  info: {
    description: '\u0420\u0430\u0431\u043E\u0447\u0438\u0435 \u0447\u0430\u0441\u044B \u0441\u0430\u043B\u043E\u043D\u0430 \u043F\u043E \u0434\u0430\u0442\u0430\u043C (\u0437\u0435\u0440\u043A\u0430\u043B\u043E Noona opening_hours, \u0444\u0430\u0437\u0430 2 own-booking)';
    displayName: '\u0427\u0430\u0441\u044B \u0441\u0430\u043B\u043E\u043D\u0430 (rezervace)';
    pluralName: 'salon-hours';
    singularName: 'salon-hour';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    closeMin: Schema.Attribute.Integer;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::salon-hour.salon-hour'
    > &
      Schema.Attribute.Private;
    openMin: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    windows: Schema.Attribute.JSON;
  };
}

export interface ApiSalonServiceSalonService
  extends Struct.CollectionTypeSchema {
  collectionName: 'salon_services';
  info: {
    description: '\u0421\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u0443\u0441\u043B\u0443\u0433 \u0440\u0435\u0437\u0435\u0440\u0432\u0430\u0446\u0438\u043E\u043D\u043D\u043E\u0439 \u0441\u0438\u0441\u0442\u0435\u043C\u044B (\u0437\u0430\u043C\u0435\u043D\u044F\u0435\u0442 Noona event_types + combo-\u0432\u0437\u0440\u044B\u0432). \u0426\u0435\u043D\u0430/\u0434\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u0431\u0440\u043E\u043D\u0438 = base + variant + \u03A3 modifiers, junior \u221220% \u0444\u043E\u0440\u043C\u0443\u043B\u043E\u0439.';
    displayName: '\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0443\u0441\u043B\u0443\u0433 (rezervace)';
    pluralName: 'salon-services';
    singularName: 'salon-service';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    category: Schema.Attribute.String;
    categoryOrder: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    color: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    durationMin: Schema.Attribute.Integer & Schema.Attribute.Required;
    icon: Schema.Attribute.Media<'images'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::salon-service.salon-service'
    > &
      Schema.Attribute.Private;
    modifiers: Schema.Attribute.Component<'booking.service-modifier', true>;
    noonaBaseId: Schema.Attribute.String & Schema.Attribute.Unique;
    onlineBookable: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    order: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    personals: Schema.Attribute.Relation<
      'manyToMany',
      'api::personal.personal'
    >;
    price: Schema.Attribute.Integer & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    restrictions: Schema.Attribute.Component<
      'booking.service-restriction',
      true
    >;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    variants: Schema.Attribute.Component<'booking.service-variant', true>;
  };
}

export interface ApiScheduledCampaignScheduledCampaign
  extends Struct.CollectionTypeSchema {
  collectionName: 'scheduled_campaigns';
  info: {
    description: '\u041E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u0430\u044F \u0440\u0430\u0441\u0441\u044B\u043B\u043A\u0430 (s323): cron api::campaign.scheduled.run() \u0448\u043B\u0451\u0442 \u0435\u0451 \u043F\u0430\u0447\u043A\u0430\u043C\u0438 \u0432 \u043E\u043A\u043D\u0435 10:00\u201313:50. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0441\u043F\u0438\u0441\u043E\u043A/\u043E\u0442\u043C\u0435\u043D\u0430/\u0442\u0435\u0441\u0442 \u2014 /api/campaign/scheduled (\u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446). \u0421\u0442\u0430\u0442\u0443\u0441 \u043D\u0430\u0437\u044B\u0432\u0430\u0435\u0442\u0441\u044F campaignStatus, \u043F\u043E\u0442\u043E\u043C\u0443 \u0447\u0442\u043E status \u0432 Strapi 5 \u0437\u0430\u0440\u0435\u0437\u0435\u0440\u0432\u0438\u0440\u043E\u0432\u0430\u043D.';
    displayName: 'Napl\u00E1novan\u00E9 kampan\u011B';
    pluralName: 'scheduled-campaigns';
    singularName: 'scheduled-campaign';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    campaignStatus: Schema.Attribute.Enumeration<
      ['planned', 'sending', 'sent', 'cancelled', 'failed']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'planned'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::scheduled-campaign.scheduled-campaign'
    > &
      Schema.Attribute.Private;
    lockedUntil: Schema.Attribute.DateTime;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    preheader: Schema.Attribute.String;
    previewSentAt: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    result: Schema.Attribute.JSON;
    segment: Schema.Attribute.Enumeration<['all', 'no_future_booking_21d']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'all'>;
    sendAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    sentAt: Schema.Attribute.DateTime;
    subject: Schema.Attribute.String & Schema.Attribute.Required;
    template: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiServiceProvidedServiceProvided
  extends Struct.CollectionTypeSchema {
  collectionName: 'services_provided';
  info: {
    description: '';
    displayName: '\u041E\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0435 \u0443\u0441\u043B\u0443\u0433\u0438';
    pluralName: 'services-provided';
    singularName: 'service-provided';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    booking: Schema.Attribute.Relation<'oneToOne', 'api::booking.booking'>;
    cash: Schema.Attribute.Boolean &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<true>;
    clientName: Schema.Attribute.String & Schema.Attribute.Required;
    comment: Schema.Attribute.RichText &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    internal: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    korekce: Schema.Attribute.JSON;
    korekceBaseUsedKc: Schema.Attribute.Decimal;
    korekceSalonAdjKc: Schema.Attribute.Decimal;
    korekceStaffOutKc: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-provided.service-provided'
    > &
      Schema.Attribute.Private;
    manualDeltaKc: Schema.Attribute.Integer;
    offer: Schema.Attribute.Relation<'manyToOne', 'api::offer.offer'>;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'> &
      Schema.Attribute.Required;
    priceBasis: Schema.Attribute.Enumeration<['catalog', 'paid']>;
    publishedAt: Schema.Attribute.DateTime;
    sale: Schema.Attribute.String;
    salonSalaries: Schema.Attribute.String & Schema.Attribute.Required;
    staffSalaries: Schema.Attribute.String & Schema.Attribute.Required;
    time: Schema.Attribute.String;
    tip: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    verify: Schema.Attribute.String;
    verifyFlags: Schema.Attribute.JSON;
    voucher: Schema.Attribute.Relation<'oneToOne', 'api::voucher.voucher'>;
  };
}

export interface ApiServiceService extends Struct.CollectionTypeSchema {
  collectionName: 'services';
  info: {
    description: '';
    displayName: '\u0421\u0435\u0440\u0432\u0438\u0441';
    pluralName: 'services';
    singularName: 'service';
  };
  options: {
    draftAndPublish: true;
  };
  pluginOptions: {
    i18n: {
      localized: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dynamicContent: Schema.Attribute.DynamicZone<
      [
        'content.content-baner',
        'content.faq',
        'content.galery',
        'content.text',
        'content.price-list',
      ]
    > &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    homeText: Schema.Attribute.Text &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }> &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 140;
      }>;
    locale: Schema.Attribute.String;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::service.service'
    >;
    metaData: Schema.Attribute.Component<'seo.meta', false> &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    offers: Schema.Attribute.Relation<'oneToMany', 'api::offer.offer'>;
    personals: Schema.Attribute.Relation<'oneToMany', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    shortTitle: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    slug: Schema.Attribute.UID<'title'> &
      Schema.Attribute.Required &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetPluginOptions<{
        i18n: {
          localized: true;
        };
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiShiftHandoverShiftHandover
  extends Struct.CollectionTypeSchema {
  collectionName: 'shift_handovers';
  info: {
    description: 'Vzkaz administr\u00E1torky dal\u0161\u00ED sm\u011Bn\u011B (s265, \u0424\u0430\u0437\u0430 2 \u043F\u043B\u0430\u043D\u0430 ADMIN_SHIFT): \u043E\u0442 \u043A\u043E\u0433\u043E, \u043A\u043E\u043C\u0443, \u0442\u0435\u043A\u0441\u0442, \u043A\u0430\u043A\u0438\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u044B/\u0441\u043E\u0437\u0434\u0430\u043D\u044B \u044D\u0442\u0438\u043C \u0436\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435\u043C, \u043A\u043E\u0433\u0434\u0430 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/smena';
    displayName: 'P\u0159ed\u00E1n\u00ED sm\u011Bny';
    pluralName: 'shift-handovers';
    singularName: 'shift-handover';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    fromLogin: Schema.Attribute.String;
    fromName: Schema.Attribute.String;
    fromPersonalDocId: Schema.Attribute.String;
    fromRole: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::shift-handover.shift-handover'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    readAt: Schema.Attribute.DateTime;
    readBy: Schema.Attribute.String;
    taskDocIds: Schema.Attribute.JSON;
    text: Schema.Attribute.Text;
    toName: Schema.Attribute.String;
    toPersonalDocId: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiShiftShift extends Struct.CollectionTypeSchema {
  collectionName: 'shifts';
  info: {
    displayName: '\u0420\u0430\u0431\u043E\u0447\u0438\u0435 \u0441\u043C\u0435\u043D\u044B';
    pluralName: 'shifts';
    singularName: 'shift';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    days: Schema.Attribute.Component<'content.week', false> &
      Schema.Attribute.Required;
    from: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::shift.shift'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    to: Schema.Attribute.Date & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    week: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface ApiSlotHoldSlotHold extends Struct.CollectionTypeSchema {
  collectionName: 'slot_holds';
  info: {
    description: '\u0412\u0440\u0435\u043C\u0435\u043D\u043D\u0430\u044F \u0440\u0435\u0437\u0435\u0440\u0432\u0430\u0446\u0438\u044F \u0441\u043B\u043E\u0442\u0430 (5 \u043C\u0438\u043D) \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0433\u043E \u0434\u0432\u0438\u0436\u043A\u0430 \u0431\u0440\u043E\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F. Ephemeral: \u0431\u0435\u0437 relations (raw-\u0432\u0441\u0442\u0430\u0432\u043A\u0438 \u0434\u0432\u0438\u0436\u043A\u0430), \u043F\u0440\u043E\u0442\u0443\u0445\u0448\u0438\u0435 \u0447\u0438\u0441\u0442\u0438\u0442 \u043A\u0440\u043E\u043D + POST /engine/holds.';
    displayName: '\u0425\u043E\u043B\u0434\u044B \u0441\u043B\u043E\u0442\u043E\u0432 (rezervace)';
    pluralName: 'slot-holds';
    singularName: 'slot-hold';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    durationMin: Schema.Attribute.Integer;
    employeeDocId: Schema.Attribute.String & Schema.Attribute.Required;
    employeeName: Schema.Attribute.String;
    endsAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::slot-hold.slot-hold'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    services: Schema.Attribute.JSON;
    sessionKey: Schema.Attribute.String;
    startsAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    totalPrice: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiStaffChecklistItemStaffChecklistItem
  extends Struct.CollectionTypeSchema {
  collectionName: 'staff_checklist_items';
  info: {
    description: '\u0421\u0432\u043E\u0438 \u043F\u0443\u043D\u043A\u0442\u044B \u0447\u0435\u043A-\u043B\u0438\u0441\u0442\u0430 \u043D\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430 (s231): \u043A\u043B\u044E\u0447\u0438, \u0444\u043E\u0440\u043C\u0430, \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0442\u0430\u0436\u2026 \u0423\u0434\u0430\u043B\u0435\u043D\u0438\u044F \u043D\u0435\u0442 \u2014 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043D\u044B\u0439 \u043F\u0443\u043D\u043A\u0442 \u0443\u0445\u043E\u0434\u0438\u0442 \u0438\u0437 \u043D\u043E\u0432\u044B\u0445 \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A, \u043E\u0442\u043C\u0435\u0442\u043A\u0438 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/staff-checklist-items';
    displayName: '\u041F\u0443\u043D\u043A\u0442 \u043E\u043D\u0431\u043E\u0440\u0434\u0438\u043D\u0433\u0430';
    pluralName: 'staff-checklist-items';
    singularName: 'staff-checklist-item';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::staff-checklist-item.staff-checklist-item'
    > &
      Schema.Attribute.Private;
    order: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    positions: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiStaffDocumentStaffDocument
  extends Struct.CollectionTypeSchema {
  collectionName: 'staff_documents';
  info: {
    description: '\u0421\u043A\u0430\u043D \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430 (s224, \u00AB\u041A\u0430\u0440\u0442\u043E\u0447\u043A\u0430 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430\u00BB \u00A73.11). \u0421\u0430\u043C \u0444\u0430\u0439\u043B \u2014 \u0432 \u0437\u0430\u043A\u0440\u044B\u0442\u043E\u043C \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0435 STAFF_FILES_DIR \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 (storedName), \u043D\u0435 \u0432 \u043C\u0435\u0434\u0438\u0430\u0442\u0435\u043A\u0435 \u0438 \u043D\u0435 \u043D\u0430 CDN. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/staff (\u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0441\u0442\u0432\u043E)';
    displayName: '\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430';
    pluralName: 'staff-documents';
    singularName: 'staff-document';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    fileName: Schema.Attribute.String;
    kind: Schema.Attribute.Enumeration<
      ['passport', 'residence', 'health', 'contract', 'license', 'other']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::staff-document.staff-document'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    size: Schema.Attribute.Integer;
    storedName: Schema.Attribute.String & Schema.Attribute.Private;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploadedBy: Schema.Attribute.String;
    validUntil: Schema.Attribute.Date;
  };
}

export interface ApiStaffNoteStaffNote extends Struct.CollectionTypeSchema {
  collectionName: 'staff_notes';
  info: {
    description: '\u0417\u0430\u043C\u0435\u0442\u043A\u0438 \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0441\u0442\u0432\u0430 \u0432 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0435 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430 (s224). \u041F\u0440\u0430\u0432\u043A\u0430 \u0438 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u2014 \u0430\u0432\u0442\u043E\u0440 \u0438\u043B\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/staff';
    displayName: '\u0417\u0430\u043C\u0435\u0442\u043A\u0430 \u043E \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0435';
    pluralName: 'staff-notes';
    singularName: 'staff-note';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    authorAccountId: Schema.Attribute.Integer;
    authorName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::staff-note.staff-note'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    text: Schema.Attribute.Text;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiStockItemStockItem extends Struct.CollectionTypeSchema {
  collectionName: 'stock_items';
  info: {
    description: '\u041F\u043E\u0437\u0438\u0446\u0438\u044F \u0441\u043A\u043B\u0430\u0434\u0430 \u0440\u0430\u0441\u0445\u043E\u0434\u043D\u0438\u043A\u043E\u0432 (s251, \u00ABSklad \u2014 z\u00E1soby\u00BB \u0424\u0430\u0437\u0430 1). \u041E\u0441\u0442\u0430\u0442\u043E\u043A `qty` \u2014 \u0432 \u0431\u0430\u0437\u043E\u0432\u043E\u0439 \u0435\u0434\u0438\u043D\u0438\u0446\u0435 (`unit`), \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0438 target \u2014 \u0432 \u0443\u043F\u0430\u043A\u043E\u0432\u043A\u0430\u0445 (`packSize`). \u0421\u0442\u0430\u0442\u0443\u0441 \u043D\u0435 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u2014 \u0432\u044B\u0432\u043E\u0434\u0438\u0442\u0441\u044F \u0438\u0437 qty/min. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/stock';
    displayName: 'Sklad \u2014 polo\u017Eka';
    pluralName: 'stock-items';
    singularName: 'stock-item';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    category: Schema.Attribute.Enumeration<
      [
        'hygiena',
        'uklid',
        'kuchyn',
        'kancelar',
        'jine',
        'nehty',
        'rasy',
        'oboci',
      ]
    > &
      Schema.Attribute.DefaultTo<'jine'>;
    countEveryDays: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<7>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByName: Schema.Attribute.String;
    lastCountedAt: Schema.Attribute.DateTime;
    lastCountedBy: Schema.Attribute.String;
    lastPrice: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stock-item.stock-item'
    > &
      Schema.Attribute.Private;
    location: Schema.Attribute.String;
    min: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    name: Schema.Attribute.String;
    note: Schema.Attribute.Text;
    notifiedStatus: Schema.Attribute.String;
    packSize: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    publishedAt: Schema.Attribute.DateTime;
    qty: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    supplier: Schema.Attribute.String;
    target: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    unit: Schema.Attribute.Enumeration<['ks', 'ml', 'g']> &
      Schema.Attribute.DefaultTo<'ks'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    url: Schema.Attribute.String;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiStockMoveStockMove extends Struct.CollectionTypeSchema {
  collectionName: 'stock_moves';
  info: {
    description: '\u0416\u0443\u0440\u043D\u0430\u043B \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u0439 \u0441\u043A\u043B\u0430\u0434\u0430 (s251): \u043F\u0435\u0440\u0435\u0441\u0447\u0451\u0442, \u043F\u0440\u0438\u0445\u043E\u0434, \u00ABdo\u0161lo/m\u00E1lo\u00BB. \u041A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u0430 \u2014 \u0432 \u0431\u0430\u0437\u043E\u0432\u043E\u0439 \u0435\u0434\u0438\u043D\u0438\u0446\u0435 \u043F\u043E\u0437\u0438\u0446\u0438\u0438, `packSize`/`unit` \u2014 \u0441\u043D\u0438\u043C\u043E\u043A \u043D\u0430 \u043C\u043E\u043C\u0435\u043D\u0442 \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u044F. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/stock';
    displayName: 'Sklad \u2014 pohyb';
    pluralName: 'stock-moves';
    singularName: 'stock-move';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    by: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    delta: Schema.Attribute.Decimal;
    itemDocId: Schema.Attribute.String;
    itemName: Schema.Attribute.String;
    kind: Schema.Attribute.Enumeration<
      ['create', 'count', 'in', 'out', 'adjust']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stock-move.stock-move'
    > &
      Schema.Attribute.Private;
    mode: Schema.Attribute.String;
    note: Schema.Attribute.Text;
    orderDocId: Schema.Attribute.String;
    packSize: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    qtyAfter: Schema.Attribute.Decimal;
    qtyBefore: Schema.Attribute.Decimal;
    role: Schema.Attribute.String;
    unit: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiStockOrderStockOrder extends Struct.CollectionTypeSchema {
  collectionName: 'stock_orders';
  info: {
    description: '\u0417\u0430\u043A\u0430\u0437 \u0440\u0430\u0441\u0445\u043E\u0434\u043D\u0438\u043A\u043E\u0432 (s252, \u00ABSklad \u2014 z\u00E1soby\u00BB \u0424\u0430\u0437\u0430 2): draft \u2192 sent \u2192 received / cancelled. `lines` \u2014 \u0441\u043D\u0438\u043C\u043E\u043A \u043F\u043E\u0437\u0438\u0446\u0438\u0439 {itemDocId, name, packSize, unit, packs, receivedPacks, price}, `receipts` \u2014 \u043F\u0440\u0438\u0445\u043E\u0434\u044B \u0441 \u0437\u0430\u0442\u0440\u0430\u0442\u043E\u0439 \u0438\u043B\u0438 \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u043C \u043D\u0430 \u043D\u0435\u0451. REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/stock/orders';
    displayName: 'Sklad \u2014 objedn\u00E1vka';
    pluralName: 'stock-orders';
    singularName: 'stock-order';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    closedBy: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByName: Schema.Attribute.String;
    createdByRole: Schema.Attribute.String;
    expectedDays: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<7>;
    lines: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stock-order.stock-order'
    > &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text;
    payment: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    receipts: Schema.Attribute.JSON;
    receivedAt: Schema.Attribute.DateTime;
    sentAt: Schema.Attribute.DateTime;
    sentBy: Schema.Attribute.String;
    status: Schema.Attribute.Enumeration<
      ['draft', 'sent', 'received', 'cancelled']
    > &
      Schema.Attribute.DefaultTo<'draft'>;
    supplier: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiTaxTax extends Struct.CollectionTypeSchema {
  collectionName: 'taxes';
  info: {
    displayName: '\u041D\u0430\u043B\u043E\u0433\u0438';
    pluralName: 'taxes';
    singularName: 'tax';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::tax.tax'> &
      Schema.Attribute.Private;
    period: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    type: Schema.Attribute.Enumeration<['social', 'health', 'income', 'all']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiTimeBlockTimeBlock extends Struct.CollectionTypeSchema {
  collectionName: 'time_blocks';
  info: {
    description: '\u041D\u0435\u0440\u0430\u0431\u043E\u0447\u0435\u0435 \u0432\u0440\u0435\u043C\u044F \u043C\u0430\u0441\u0442\u0435\u0440\u043E\u0432 (\u0437\u0435\u0440\u043A\u0430\u043B\u043E Noona blocked_times, \u0444\u0430\u0437\u0430 2 own-booking)';
    displayName: '\u0411\u043B\u043E\u043A\u0438 \u0432\u0440\u0435\u043C\u0435\u043D\u0438 (rezervace)';
    pluralName: 'time-blocks';
    singularName: 'time-block';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    approvalStatus: Schema.Attribute.Enumeration<
      ['approved', 'pending', 'rejected']
    > &
      Schema.Attribute.DefaultTo<'approved'>;
    approvedAt: Schema.Attribute.DateTime;
    approvedByName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    createdByName: Schema.Attribute.String;
    date: Schema.Attribute.Date;
    employee: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    employeeNameRaw: Schema.Attribute.String;
    endsAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::time-block.time-block'
    > &
      Schema.Attribute.Private;
    noonaBlockedId: Schema.Attribute.String;
    noonaEmployeeId: Schema.Attribute.String;
    noonaKey: Schema.Attribute.String;
    pendingPushAt: Schema.Attribute.DateTime;
    proposedAt: Schema.Attribute.DateTime;
    proposedByName: Schema.Attribute.String;
    proposedEndsAt: Schema.Attribute.DateTime;
    proposedStartsAt: Schema.Attribute.DateTime;
    proposedTitle: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    startsAt: Schema.Attribute.DateTime;
    theme: Schema.Attribute.String;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiTimeOffTimeOff extends Struct.CollectionTypeSchema {
  collectionName: 'time_offs';
  info: {
    description: '\u042D\u0432\u0438\u0434\u0435\u043D\u0446\u0438\u044F \u0431\u043E\u043B\u044C\u043D\u0438\u0447\u043D\u044B\u0445 \u0438 \u043E\u0442\u043F\u0443\u0441\u043A\u043E\u0432 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u043E\u0432';
    displayName: '\u0411\u043E\u043B\u044C\u043D\u0438\u0447\u043D\u044B\u0435 \u0438 \u043E\u0442\u043F\u0443\u0441\u043A\u0430';
    pluralName: 'time-offs';
    singularName: 'time-off';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    blockSeriesKey: Schema.Attribute.String;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    endDate: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::time-off.time-off'
    > &
      Schema.Attribute.Private;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    startDate: Schema.Attribute.Date & Schema.Attribute.Required;
    type: Schema.Attribute.Enumeration<['sick', 'vacation', 'personal']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'sick'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiUnsubscribeUnsubscribeLog
  extends Struct.CollectionTypeSchema {
  collectionName: 'unsubscribe_logs';
  info: {
    description: '\u0416\u0443\u0440\u043D\u0430\u043B \u043E\u0442\u043F\u0438\u0441\u043E\u043A \u043E\u0442 \u043F\u0438\u0441\u0435\u043C \u043F\u043E \u0441\u0441\u044B\u043B\u043A\u0435 (s271): \u043A\u0442\u043E \u043E\u0442\u043F\u0438\u0441\u0430\u043B\u0441\u044F \u0438\u043B\u0438 \u0432\u0435\u0440\u043D\u0443\u043B\u0441\u044F, \u0447\u0435\u0440\u0435\u0437 \u0447\u0442\u043E (\u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430 / \u043A\u043D\u043E\u043F\u043A\u0430 \u043F\u043E\u0447\u0442\u043E\u0432\u0438\u043A\u0430), \u0438\u0437 \u043A\u0430\u043A\u043E\u0433\u043E \u043F\u0438\u0441\u044C\u043C\u0430 \u0438 \u043F\u043E\u0447\u0435\u043C\u0443. \u041F\u0438\u0448\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0435\u0440\u0432\u0435\u0440; REST \u2014 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435.';
    displayName: 'Unsubscribe logs';
    pluralName: 'unsubscribe-logs';
    singularName: 'unsubscribe-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.Enumeration<['unsubscribe', 'resubscribe']> &
      Schema.Attribute.Required;
    clientDocId: Schema.Attribute.String & Schema.Attribute.Required;
    clientName: Schema.Attribute.String;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::unsubscribe.unsubscribe-log'
    > &
      Schema.Attribute.Private;
    origin: Schema.Attribute.Enumeration<
      [
        'comeback',
        'review',
        'campaign',
        'confirmation',
        'booking',
        'voucher',
        'cabinet',
      ]
    >;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Enumeration<
      [
        'too_often',
        'not_interested',
        'not_coming',
        'other_salon',
        'never_signed',
        'other',
      ]
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    via: Schema.Attribute.Enumeration<['link', 'one_click', 'form']>;
  };
}

export interface ApiUpsellAttemptUpsellAttempt
  extends Struct.CollectionTypeSchema {
  collectionName: 'upsell_attempts';
  info: {
    description: '\u0427\u0442\u043E \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440 \u043E\u0442\u043C\u0435\u0442\u0438\u043B \u043F\u043E \u043A\u043B\u0438\u0435\u043D\u0442\u0443, \u043A\u043E\u0442\u043E\u0440\u044B\u0439 \u0431\u044B\u043B \u0432 \u0441\u0430\u043B\u043E\u043D\u0435: \u043E\u0442\u043A\u0430\u0437 \u0438\u043B\u0438 \u043D\u0435 \u043F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u043B\u0438 (+ \u043F\u0440\u0438\u0447\u0438\u043D\u0430). \u041E\u0434\u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u044C \u043D\u0430 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 \u0432 \u0434\u0435\u043D\u044C. \u0414\u043E\u0437\u0430\u043F\u0438\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u043D\u043D\u0430\u044F \u2014 \u043D\u0435 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u0437\u0434\u0435\u0441\u044C, \u0431\u0435\u0440\u0451\u0442\u0441\u044F \u0438\u0437 \u0431\u0440\u043E\u043D\u0438.';
    displayName: '\u0414\u043E\u0437\u0430\u043F\u0438\u0441\u0438: \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u044F';
    pluralName: 'upsell-attempts';
    singularName: 'upsell-attempt';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    adminUsername: Schema.Attribute.String;
    client: Schema.Attribute.Relation<'manyToOne', 'api::client.client'>;
    clientName: Schema.Attribute.String;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::upsell-attempt.upsell-attempt'
    > &
      Schema.Attribute.Private;
    outcome: Schema.Attribute.Enumeration<['declined', 'not_offered']> &
      Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiVaucherPageVaucherPage extends Struct.SingleTypeSchema {
  collectionName: 'vaucher_pages';
  info: {
    displayName: '\u0412\u0430\u0443\u0447\u0435\u0440\u044B \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430';
    pluralName: 'vaucher-pages';
    singularName: 'vaucher-page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dynamicContent: Schema.Attribute.DynamicZone<
      ['content.text', 'content.galery', 'content.faq', 'content.content-baner']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::vaucher-page.vaucher-page'
    > &
      Schema.Attribute.Private;
    metaData: Schema.Attribute.Component<'seo.meta', false>;
    publishedAt: Schema.Attribute.DateTime;
    serviceVouchers: Schema.Attribute.Component<
      'vouchers.service-voucher',
      true
    >;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiVoucherPaymentVoucherPayment
  extends Struct.CollectionTypeSchema {
  collectionName: 'voucher_payments';
  info: {
    description: 'Platba d\u00E1rkov\u00E9ho voucheru p\u0159es Comgate (s275). REST-rout\u016F nen\u00ED: zalo\u017Een\u00ED \u2014 ve\u0159ejn\u00E1 ru\u010Dka POST /api/engine/vouchers/checkout, stav \u2014 push Comgate + ov\u011B\u0159en\u00ED dotazem, seznam a vr\u00E1cen\u00ED pen\u011Bz \u2014 /engine/admin/voucher-payments (veden\u00ED). s329: price = nomin\u00E1l voucheru, surcharge = doplatek za ti\u0161t\u011Bn\u00FD voucher; v Comgate se plat\u00ED price + surcharge. refundAmount = kolik se vr\u00E1tilo (K\u010D). s331: surcharge = tisk + doprava (rozpad je na voucheru), buyerName = adres\u00E1t z\u00E1silky (web u\u017E jm\u00E9no kupuj\u00EDc\u00EDho nesb\u00EDr\u00E1).';
    displayName: 'Platby voucher\u016F kartou';
    pluralName: 'voucher-payments';
    singularName: 'voucher-payment';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    adConsent: Schema.Attribute.Boolean;
    adEvents: Schema.Attribute.JSON;
    adTracking: Schema.Attribute.JSON & Schema.Attribute.Private;
    attribution: Schema.Attribute.JSON;
    buyerName: Schema.Attribute.String;
    cancelledAt: Schema.Attribute.DateTime;
    catalogId: Schema.Attribute.String & Schema.Attribute.Required;
    checkedAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deliveryMethod: Schema.Attribute.String;
    email: Schema.Attribute.Email & Schema.Attribute.Required;
    failReason: Schema.Attribute.String;
    forName: Schema.Attribute.String;
    idVoucher: Schema.Attribute.String & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::voucher-payment.voucher-payment'
    > &
      Schema.Attribute.Private;
    mailError: Schema.Attribute.Text;
    mailSentAt: Schema.Attribute.DateTime;
    marketingNotice: Schema.Attribute.JSON;
    method: Schema.Attribute.String;
    paidAt: Schema.Attribute.DateTime;
    paymentStatus: Schema.Attribute.Enumeration<
      ['pending', 'paid', 'cancelled', 'refunded']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    price: Schema.Attribute.Integer & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    refundAmount: Schema.Attribute.Integer;
    refundedAt: Schema.Attribute.DateTime;
    refundedBy: Schema.Attribute.String;
    serviceName: Schema.Attribute.String;
    surcharge: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    test: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    token: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    transId: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    voucherDocId: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface ApiVoucherVoucher extends Struct.CollectionTypeSchema {
  collectionName: 'vouchers';
  info: {
    description: 's329/s331 (ti\u0161t\u011Bn\u00FD voucher): deliveryMethod email | pickup/post/post_registered/alzabox/handover (v\u0161e krom\u011B email = ti\u0161t\u011Bn\u00FD), surcharge = cel\u00FD doplatek (paperFee tisk + deliveryFee doprava; nomin\u00E1l je v sum), address* = adresa pro \u010Ceskou po\u0161tu, fulfillment* = fronta k vy\u0159\u00EDzen\u00ED. Pole fronty m\u011Bn\u00ED /engine/admin/vouchers/paper \u2014 ru\u010Dn\u011B v panelu je neupravujte.';
    displayName: '\u0412\u0430\u0443\u0447\u0435\u0440\u044B';
    pluralName: 'vouchers';
    singularName: 'voucher';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    addressCity: Schema.Attribute.String;
    addressStreet: Schema.Attribute.String;
    addressZip: Schema.Attribute.String;
    comentUser: Schema.Attribute.Text;
    commentAdmin: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dateOrder: Schema.Attribute.Date & Schema.Attribute.Required;
    datePay: Schema.Attribute.Date;
    dateRealized: Schema.Attribute.Date;
    deliveryFee: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    deliveryMethod: Schema.Attribute.Enumeration<
      ['email', 'pickup', 'post', 'post_registered', 'alzabox', 'handover']
    > &
      Schema.Attribute.DefaultTo<'email'>;
    doneAt: Schema.Attribute.DateTime;
    doneBy: Schema.Attribute.String;
    email: Schema.Attribute.Email;
    for: Schema.Attribute.String;
    fulfillmentCancelledAt: Schema.Attribute.DateTime;
    fulfillmentHistory: Schema.Attribute.JSON;
    fulfillmentMailError: Schema.Attribute.Text;
    fulfillmentStatus: Schema.Attribute.Enumeration<
      ['new', 'printed', 'ready', 'shipped', 'done', 'cancelled']
    >;
    idVoucher: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::voucher.voucher'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    paidMailSentAt: Schema.Attribute.DateTime;
    paperFee: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    paymentStatus: Schema.Attribute.Enumeration<
      ['manual', 'pending', 'paid', 'cancelled', 'refunded']
    > &
      Schema.Attribute.DefaultTo<'manual'>;
    phone: Schema.Attribute.String;
    pickupPoint: Schema.Attribute.JSON;
    printedAt: Schema.Attribute.DateTime;
    printedBy: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    readyAt: Schema.Attribute.DateTime;
    readyBy: Schema.Attribute.String;
    readyMailSentAt: Schema.Attribute.DateTime;
    recipientName: Schema.Attribute.String;
    serviceName: Schema.Attribute.String;
    shippedAt: Schema.Attribute.DateTime;
    shippedBy: Schema.Attribute.String;
    shippedMailSentAt: Schema.Attribute.DateTime;
    sum: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    surcharge: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    surchargeRefunded: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    trackingNumber: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiWorkReportWorkReport extends Struct.CollectionTypeSchema {
  collectionName: 'work_reports';
  info: {
    description: '\u0415\u0436\u0435\u0434\u043D\u0435\u0432\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0449\u0435\u0439 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0443 (s239). REST-\u0440\u043E\u0443\u0442\u043E\u0432 \u043D\u0435\u0442: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0443\u0447\u043A\u0438 /engine/admin/work-reports';
    displayName: 'V\u00FDkaz pr\u00E1ce';
    pluralName: 'work-reports';
    singularName: 'work-report';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    authorAccountId: Schema.Attribute.Integer;
    authorName: Schema.Attribute.String;
    carried: Schema.Attribute.Text;
    comments: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    dayOffReason: Schema.Attribute.Enumeration<
      ['weekend', 'vacation', 'sick', 'other']
    >;
    done: Schema.Attribute.Text;
    editedAt: Schema.Attribute.DateTime;
    history: Schema.Attribute.JSON;
    hours: Schema.Attribute.Decimal;
    items: Schema.Attribute.JSON;
    kind: Schema.Attribute.Enumeration<['day', 'week']> &
      Schema.Attribute.DefaultTo<'day'>;
    late: Schema.Attribute.Enumeration<['on_time', 'late']>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::work-report.work-report'
    > &
      Schema.Attribute.Private;
    needsOwner: Schema.Attribute.Text;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    planTomorrow: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    rating: Schema.Attribute.Integer;
    reviewedAt: Schema.Attribute.DateTime;
    reviewedBy: Schema.Attribute.String;
    status: Schema.Attribute.Enumeration<['submitted', 'day_off']>;
    submittedAt: Schema.Attribute.DateTime;
    systemFacts: Schema.Attribute.JSON;
    taskNotes: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiWorkTimeWorkTime extends Struct.CollectionTypeSchema {
  collectionName: 'work_times';
  info: {
    description: '';
    displayName: '\u0420\u0430\u0431\u043E\u0447\u0438\u0435 \u0447\u0430\u0441\u044B';
    pluralName: 'work-times';
    singularName: 'work-time';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    comment: Schema.Attribute.RichText &
      Schema.Attribute.Required &
      Schema.Attribute.CustomField<
        'plugin::ckeditor5.CKEditor',
        {
          preset: 'defaultHtml';
        }
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    endTime: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.CustomField<'global::time-slot'> &
      Schema.Attribute.DefaultTo<'19:00'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::work-time.work-time'
    > &
      Schema.Attribute.Private;
    personal: Schema.Attribute.Relation<'manyToOne', 'api::personal.personal'>;
    publishedAt: Schema.Attribute.DateTime;
    startTime: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.CustomField<'global::time-slot'> &
      Schema.Attribute.DefaultTo<'10:00'>;
    sum: Schema.Attribute.Decimal & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginContentManagerOrganizerContentManagerConfiguration
  extends Struct.CollectionTypeSchema {
  collectionName: 'content_manager_organizer_configurations';
  info: {
    description: 'Stores the Content Manager configuration';
    displayName: 'Content Manager Configuration';
    pluralName: 'content-manager-configurations';
    singularName: 'content-manager-configuration';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    config: Schema.Attribute.JSON & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    key: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-manager-organizer.content-manager-configuration'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginContentReleasesRelease
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_releases';
  info: {
    displayName: 'Release';
    pluralName: 'releases';
    singularName: 'release';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    releasedAt: Schema.Attribute.DateTime;
    scheduledAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['ready', 'blocked', 'failed', 'done', 'empty']
    > &
      Schema.Attribute.Required;
    timezone: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginContentReleasesReleaseAction
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_release_actions';
  info: {
    displayName: 'Release Action';
    pluralName: 'release-actions';
    singularName: 'release-action';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentType: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    entryDocumentId: Schema.Attribute.String;
    isEntryValid: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    release: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::content-releases.release'
    >;
    type: Schema.Attribute.Enumeration<['publish', 'unpublish']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginI18NLocale extends Struct.CollectionTypeSchema {
  collectionName: 'i18n_locale';
  info: {
    collectionName: 'locales';
    description: '';
    displayName: 'Locale';
    pluralName: 'locales';
    singularName: 'locale';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String & Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::i18n.locale'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.SetMinMax<
        {
          max: 50;
          min: 1;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflow
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows';
  info: {
    description: '';
    displayName: 'Workflow';
    name: 'Workflow';
    pluralName: 'workflows';
    singularName: 'workflow';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentTypes: Schema.Attribute.JSON &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'[]'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    stageRequiredToPublish: Schema.Attribute.Relation<
      'oneToOne',
      'plugin::review-workflows.workflow-stage'
    >;
    stages: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflowStage
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows_stages';
  info: {
    description: '';
    displayName: 'Stages';
    name: 'Workflow Stage';
    pluralName: 'workflow-stages';
    singularName: 'workflow-stage';
  };
  options: {
    draftAndPublish: false;
    version: '1.1.0';
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    color: Schema.Attribute.String & Schema.Attribute.DefaultTo<'#4945FF'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    permissions: Schema.Attribute.Relation<'manyToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    workflow: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::review-workflows.workflow'
    >;
  };
}

export interface PluginUploadFile extends Struct.CollectionTypeSchema {
  collectionName: 'files';
  info: {
    description: '';
    displayName: 'File';
    pluralName: 'files';
    singularName: 'file';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    alternativeText: Schema.Attribute.Text;
    caption: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    ext: Schema.Attribute.String;
    focalPoint: Schema.Attribute.JSON;
    folder: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'> &
      Schema.Attribute.Private;
    folderPath: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    formats: Schema.Attribute.JSON;
    hash: Schema.Attribute.String & Schema.Attribute.Required;
    height: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.file'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String & Schema.Attribute.Required;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    previewUrl: Schema.Attribute.Text;
    provider: Schema.Attribute.String & Schema.Attribute.Required;
    provider_metadata: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    related: Schema.Attribute.Relation<'morphToMany'>;
    size: Schema.Attribute.Decimal & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    url: Schema.Attribute.Text & Schema.Attribute.Required;
    width: Schema.Attribute.Integer;
  };
}

export interface PluginUploadFolder extends Struct.CollectionTypeSchema {
  collectionName: 'upload_folders';
  info: {
    displayName: 'Folder';
    pluralName: 'folders';
    singularName: 'folder';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    children: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.folder'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    files: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.file'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.folder'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    parent: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'>;
    path: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    pathId: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsRole
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.role'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.String & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    >;
  };
}

export interface PluginUsersPermissionsUser
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'user';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
    timestamps: true;
  };
  attributes: {
    blocked: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    confirmationToken: Schema.Attribute.String & Schema.Attribute.Private;
    confirmed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    provider: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
  };
}

declare module '@strapi/strapi' {
  export module Public {
    export interface ContentTypeSchemas {
      'admin::api-token': AdminApiToken;
      'admin::api-token-permission': AdminApiTokenPermission;
      'admin::permission': AdminPermission;
      'admin::role': AdminRole;
      'admin::session': AdminSession;
      'admin::transfer-token': AdminTransferToken;
      'admin::transfer-token-permission': AdminTransferTokenPermission;
      'admin::user': AdminUser;
      'api::ad-spend.ad-spend': ApiAdSpendAdSpend;
      'api::add-money.add-money': ApiAddMoneyAddMoney;
      'api::admin-user.admin-user': ApiAdminUserAdminUser;
      'api::article.article': ApiArticleArticle;
      'api::avans.avans': ApiAvansAvans;
      'api::banner.banner': ApiBannerBanner;
      'api::blog-page.blog-page': ApiBlogPageBlogPage;
      'api::blog-plan.blog-plan': ApiBlogPlanBlogPlan;
      'api::blog-topic.blog-topic': ApiBlogTopicBlogTopic;
      'api::blog.blog': ApiBlogBlog;
      'api::booking-label.booking-label': ApiBookingLabelBookingLabel;
      'api::booking.booking': ApiBookingBooking;
      'api::calendar-log.calendar-log': ApiCalendarLogCalendarLog;
      'api::card-profit.card-profit': ApiCardProfitCardProfit;
      'api::cash.cash': ApiCashCash;
      'api::chat-message.chat-message': ApiChatMessageChatMessage;
      'api::chat-session.chat-session': ApiChatSessionChatSession;
      'api::client-error-log.client-error-log': ApiClientErrorLogClientErrorLog;
      'api::client-login-token.client-login-token': ApiClientLoginTokenClientLoginToken;
      'api::client-merge-log.client-merge-log': ApiClientMergeLogClientMergeLog;
      'api::client.client': ApiClientClient;
      'api::comeback-reminder-log.comeback-reminder-log': ApiComebackReminderLogComebackReminderLog;
      'api::contact.contact': ApiContactContact;
      'api::cost-cash-skip.cost-cash-skip': ApiCostCashSkipCostCashSkip;
      'api::cost-file.cost-file': ApiCostFileCostFile;
      'api::cost-request.cost-request': ApiCostRequestCostRequest;
      'api::cost.cost': ApiCostCost;
      'api::eet-receipt.eet-receipt': ApiEetReceiptEetReceipt;
      'api::email-campaign-log.email-campaign-log': ApiEmailCampaignLogEmailCampaignLog;
      'api::extra-profit.extra-profit': ApiExtraProfitExtraProfit;
      'api::firm-inquiry.firm-inquiry': ApiFirmInquiryFirmInquiry;
      'api::google-review.google-review': ApiGoogleReviewGoogleReview;
      'api::homepage.homepage': ApiHomepageHomepage;
      'api::loyalty-transaction.loyalty-transaction': ApiLoyaltyTransactionLoyaltyTransaction;
      'api::master-schedule.master-schedule': ApiMasterScheduleMasterSchedule;
      'api::navigation.navigation': ApiNavigationNavigation;
      'api::note.note': ApiNoteNote;
      'api::offer.offer': ApiOfferOffer;
      'api::owner-task-file.owner-task-file': ApiOwnerTaskFileOwnerTaskFile;
      'api::owner-task.owner-task': ApiOwnerTaskOwnerTask;
      'api::payroll.payroll': ApiPayrollPayroll;
      'api::penalty.penalty': ApiPenaltyPenalty;
      'api::personal.personal': ApiPersonalPersonal;
      'api::pricelist-page.pricelist-page': ApiPricelistPagePricelistPage;
      'api::push-subscription.push-subscription': ApiPushSubscriptionPushSubscription;
      'api::qr-pay.qr-pay': ApiQrPayQrPay;
      'api::redemption.redemption': ApiRedemptionRedemption;
      'api::review-request-log.review-request-log': ApiReviewRequestLogReviewRequestLog;
      'api::reward.reward': ApiRewardReward;
      'api::salary.salary': ApiSalarySalary;
      'api::salon-hour.salon-hour': ApiSalonHourSalonHour;
      'api::salon-service.salon-service': ApiSalonServiceSalonService;
      'api::scheduled-campaign.scheduled-campaign': ApiScheduledCampaignScheduledCampaign;
      'api::service-provided.service-provided': ApiServiceProvidedServiceProvided;
      'api::service.service': ApiServiceService;
      'api::shift-handover.shift-handover': ApiShiftHandoverShiftHandover;
      'api::shift.shift': ApiShiftShift;
      'api::slot-hold.slot-hold': ApiSlotHoldSlotHold;
      'api::staff-checklist-item.staff-checklist-item': ApiStaffChecklistItemStaffChecklistItem;
      'api::staff-document.staff-document': ApiStaffDocumentStaffDocument;
      'api::staff-note.staff-note': ApiStaffNoteStaffNote;
      'api::stock-item.stock-item': ApiStockItemStockItem;
      'api::stock-move.stock-move': ApiStockMoveStockMove;
      'api::stock-order.stock-order': ApiStockOrderStockOrder;
      'api::tax.tax': ApiTaxTax;
      'api::time-block.time-block': ApiTimeBlockTimeBlock;
      'api::time-off.time-off': ApiTimeOffTimeOff;
      'api::unsubscribe.unsubscribe-log': ApiUnsubscribeUnsubscribeLog;
      'api::upsell-attempt.upsell-attempt': ApiUpsellAttemptUpsellAttempt;
      'api::vaucher-page.vaucher-page': ApiVaucherPageVaucherPage;
      'api::voucher-payment.voucher-payment': ApiVoucherPaymentVoucherPayment;
      'api::voucher.voucher': ApiVoucherVoucher;
      'api::work-report.work-report': ApiWorkReportWorkReport;
      'api::work-time.work-time': ApiWorkTimeWorkTime;
      'plugin::content-manager-organizer.content-manager-configuration': PluginContentManagerOrganizerContentManagerConfiguration;
      'plugin::content-releases.release': PluginContentReleasesRelease;
      'plugin::content-releases.release-action': PluginContentReleasesReleaseAction;
      'plugin::i18n.locale': PluginI18NLocale;
      'plugin::review-workflows.workflow': PluginReviewWorkflowsWorkflow;
      'plugin::review-workflows.workflow-stage': PluginReviewWorkflowsWorkflowStage;
      'plugin::upload.file': PluginUploadFile;
      'plugin::upload.folder': PluginUploadFolder;
      'plugin::users-permissions.permission': PluginUsersPermissionsPermission;
      'plugin::users-permissions.role': PluginUsersPermissionsRole;
      'plugin::users-permissions.user': PluginUsersPermissionsUser;
    }
  }
}
