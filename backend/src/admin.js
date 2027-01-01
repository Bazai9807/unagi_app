import { registerPlatform } from './admin/platform.js';
import { registerResources } from './admin/resources.js';
import { registerThemes } from './admin/themes.js';
import { registerStaff } from './admin/staff.js';
import { registerIntegrations } from './admin/integrations.js';

export function registerAdmin(app, db, config) {
  const writeRoles = ['owner', 'manager'];
  registerPlatform(app, db);
  registerResources(app, db, config, writeRoles);
  registerThemes(app, db, writeRoles);
  registerStaff(app, db);
  registerIntegrations(app, db, config);
}
