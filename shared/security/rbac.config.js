const ROLE_PERMISSIONS = {
  ADMIN: ['*'],
  CUSTOMER: ['order:create', 'order:read', 'order:update', 'order:cancel', 'return:create', 'return:read', 'tracking:read', 'notification:read'],
  DRIVER: ['delivery:read', 'delivery:write', 'tracking:read', 'tracking:write', 'cod:create', 'cod:read', 'transport:read'],
  WAREHOUSE_STAFF: ['warehouse:read', 'inventory:read', 'inventory:write', 'order:read', 'order:update_status', 'tracking:write'],
  WAREHOUSE_MANAGER: ['warehouse:read', 'warehouse:write', 'inventory:read', 'inventory:write', 'order:read', 'order:update_status', 'analytics:read'],
  SUPPORT: ['order:read', 'order:update', 'order:cancel', 'return:read', 'return:write', 'tracking:read', 'notification:create', 'notification:read'],
  FINANCE: ['finance:read', 'finance:write', 'cod:create', 'cod:read', 'cod:write', 'settlement:read', 'settlement:write', 'report:read', 'report:generate'],
  ANALYST: ['analytics:read', 'report:read', 'report:generate']
};

function hasPermission(role, permission) {
  const permissions = ROLE_PERMISSIONS[String(role || '').toUpperCase()] || [];
  return permissions.includes('*') || permissions.includes(permission);
}

module.exports = { ROLE_PERMISSIONS, hasPermission };
