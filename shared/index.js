// shared/index.js
// Central export for all shared libraries

module.exports = {
  // Security
  AuthMiddleware: require('./security/auth.middleware'),
  PIIMasker: require('./security/pii-masker'),
  SecurePODStorage: require('./security/secure-pod-storage'),
  Encryption: require('./security/encryption'),
  RBACConfig: require('./security/rbac.config'),
  
  // Database
  Database: require('./database/connection'),
  BaseRepository: require('./database/repositories/base.repository'),
  
  // Messaging
  MessageQueue: require('./messaging/connection'),
  BasePublisher: require('./messaging/publishers/base.publisher'),
  BaseConsumer: require('./messaging/consumers/base.consumer'),
  
  // Logging
  Logger: require('./common/logger'),
  
  // Utils
  DateUtils: require('./common/utils/date-utils'),
  StringUtils: require('./common/utils/string-utils'),
  Validators: require('./validation'),
  
  // Constants
  Constants: require('./common/constants'),
  ErrorCodes: require('./common/errors/error-codes')
};