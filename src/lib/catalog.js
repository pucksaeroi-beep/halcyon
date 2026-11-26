// What Halcyon knows about each Azure resource type: a friendly name, a category, an icon,
// the fields worth showing first ("highlights") and the extra tabs it gets.

export const CATEGORIES = [
  { key: 'ai', label: 'AI & Foundry', icon: 'sparkles', tint: '#8b5cf6' },
  { key: 'storage', label: 'Storage', icon: 'bucket', tint: '#0ea5e9' },
  { key: 'data', label: 'Databases & Cache', icon: 'database', tint: '#2563eb' },
  { key: 'security', label: 'Security & Identity', icon: 'shield', tint: '#d97706' },
  { key: 'integration', label: 'Messaging', icon: 'message', tint: '#10b981' },
  { key: 'monitor', label: 'Monitoring', icon: 'activity', tint: '#ec4899' },
  { key: 'network', label: 'Networking', icon: 'network', tint: '#14b8a6' },
  { key: 'compute', label: 'Apps & Containers', icon: 'container', tint: '#6366f1' },
  { key: 'other', label: 'Other', icon: 'box', tint: '#64748b' },
];

// f(path, label, opts): opts.copy, opts.secret, opts.mono, opts.link
const f = (path, label, o = {}) => ({ path, label, ...o });

const T = {
  'microsoft.cognitiveservices/accounts': {
    label: 'AI Services', cat: 'ai', icon: 'sparkles',
    sub: (r) => (r.kind === 'AIServices' ? 'AI Foundry resource' : r.kind ? `Cognitive Services · ${r.kind}` : 'Cognitive Services'),
    highlights: [f('properties.endpoint', 'Endpoint', { copy: true, mono: true }), f('properties.endpoints.OpenAI Language Model Instance API', 'OpenAI endpoint', { copy: true, mono: true }), f('properties.endpoints.AI Foundry API', 'Foundry endpoint', { copy: true, mono: true }), f('properties.customSubDomainName', 'Subdomain'), f('properties.publicNetworkAccess', 'Public access')],
    tabs: ['aiDeploy', 'aiProjects', 'aiKeys'],
  },
  'microsoft.cognitiveservices/accounts/projects': {
    label: 'Foundry Project', cat: 'ai', icon: 'brain',
    highlights: [f('properties.endpoints.AI Foundry API', 'Project endpoint', { copy: true, mono: true }), f('properties.displayName', 'Display name')],
  },
  'microsoft.machinelearningservices/workspaces': { label: 'AI Hub / ML Workspace', cat: 'ai', icon: 'brain', highlights: [f('properties.discoveryUrl', 'Discovery URL', { copy: true, mono: true })] },
  'microsoft.search/searchservices': { label: 'AI Search', cat: 'ai', icon: 'search' },

  'microsoft.storage/storageaccounts': {
    label: 'Storage Account', cat: 'storage', icon: 'bucket',
    sub: (r) => [r.kind, r.sku].filter(Boolean).join(' · '),
    highlights: [f('properties.primaryEndpoints.blob', 'Blob endpoint', { copy: true, mono: true }), f('properties.accessTier', 'Default tier'), f('properties.minimumTlsVersion', 'Minimum TLS'), f('properties.allowBlobPublicAccess', 'Public blob access'), f('properties.statusOfPrimary', 'Status')],
    tabs: ['blobs', 'storageKeys'],
  },

  'microsoft.dbforpostgresql/flexibleservers': {
    label: 'PostgreSQL Flexible Server', cat: 'data', icon: 'database',
    highlights: [f('properties.fullyQualifiedDomainName', 'Host', { copy: true, mono: true }), f('properties.state', 'State'), f('properties.version', 'PostgreSQL'), f('properties.administratorLogin', 'Admin login', { copy: true, mono: true }), f('properties.storage.storageSizeGB', 'Storage (GB)'), f('properties.network.publicNetworkAccess', 'Public access'), f('properties.backup.backupRetentionDays', 'Backup days')],
    tabs: ['pg'],
  },
  'microsoft.dbformysql/flexibleservers': { label: 'MySQL Flexible Server', cat: 'data', icon: 'database', highlights: [f('properties.fullyQualifiedDomainName', 'Host', { copy: true, mono: true }), f('properties.state', 'State'), f('properties.version', 'Version')] },
  'microsoft.sql/servers': { label: 'SQL Server', cat: 'data', icon: 'database', highlights: [f('properties.fullyQualifiedDomainName', 'Host', { copy: true, mono: true })] },
  'microsoft.sql/servers/databases': { label: 'SQL Database', cat: 'data', icon: 'database' },
  'microsoft.documentdb/databaseaccounts': { label: 'Cosmos DB', cat: 'data', icon: 'globe', highlights: [f('properties.documentEndpoint', 'Endpoint', { copy: true, mono: true })] },
  'microsoft.cache/redisenterprise': {
    label: 'Azure Managed Redis', cat: 'data', icon: 'zap',
    highlights: [f('properties.hostName', 'Host', { copy: true, mono: true }), f('properties.resourceState', 'State'), f('properties.minimumTlsVersion', 'Minimum TLS'), f('properties.highAvailability', 'High availability')],
    tabs: ['redis'],
  },
  'microsoft.cache/redis': {
    label: 'Azure Cache for Redis', cat: 'data', icon: 'zap',
    highlights: [f('properties.hostName', 'Host', { copy: true, mono: true }), f('properties.sslPort', 'TLS port'), f('properties.provisioningState', 'State')],
    tabs: ['redis'],
  },

  'microsoft.keyvault/vaults': {
    label: 'Key Vault', cat: 'security', icon: 'key',
    highlights: [f('properties.vaultUri', 'Vault URI', { copy: true, mono: true }), f('properties.enableRbacAuthorization', 'RBAC permissions'), f('properties.softDeleteRetentionInDays', 'Soft-delete days'), f('properties.publicNetworkAccess', 'Public access')],
    tabs: ['secrets', 'kvKeys'],
  },
  'microsoft.managedidentity/userassignedidentities': {
    label: 'Managed Identity', cat: 'security', icon: 'fingerprint',
    highlights: [f('properties.clientId', 'Client ID', { copy: true, mono: true }), f('properties.principalId', 'Principal (object) ID', { copy: true, mono: true }), f('properties.tenantId', 'Tenant ID', { copy: true, mono: true })],
  },

  'microsoft.communication/communicationservices': {
    label: 'Communication Services', cat: 'integration', icon: 'message',
    highlights: [f('properties.hostName', 'Endpoint', { copy: true, mono: true }), f('properties.dataLocation', 'Data location')],
    tabs: ['acsKeys'],
  },
  'microsoft.communication/emailservices': { label: 'Email Communication', cat: 'integration', icon: 'mail', highlights: [f('properties.dataLocation', 'Data location')] },
  'microsoft.communication/emailservices/domains': { label: 'Email Domain', cat: 'integration', icon: 'mail', highlights: [f('properties.mailFromSenderDomain', 'Sender domain', { copy: true })] },
  'microsoft.servicebus/namespaces': {
    label: 'Service Bus', cat: 'integration', icon: 'inbox',
    highlights: [f('properties.serviceBusEndpoint', 'Endpoint', { copy: true, mono: true }), f('properties.status', 'Status'), f('properties.minimumTlsVersion', 'Minimum TLS')],
    tabs: ['sb'],
  },
  'microsoft.eventhub/namespaces': { label: 'Event Hubs', cat: 'integration', icon: 'inbox' },
  'microsoft.eventgrid/topics': { label: 'Event Grid Topic', cat: 'integration', icon: 'zap' },

  'microsoft.operationalinsights/workspaces': {
    label: 'Log Analytics', cat: 'monitor', icon: 'activity',
    highlights: [f('properties.customerId', 'Workspace ID', { copy: true, mono: true }), f('properties.retentionInDays', 'Retention (days)'), f('properties.workspaceCapping.dailyQuotaGb', 'Daily cap (GB)')],
    tabs: ['kql'],
    kqlSample: 'search *\n| summarize count() by $table\n| order by count_ desc',
  },
  'microsoft.insights/components': {
    label: 'Application Insights', cat: 'monitor', icon: 'chart',
    highlights: [f('properties.ConnectionString', 'Connection string', { copy: true, mono: true, secret: true }), f('properties.InstrumentationKey', 'Instrumentation key', { copy: true, mono: true }), f('properties.AppId', 'App ID', { copy: true, mono: true }), f('properties.RetentionInDays', 'Retention (days)')],
    tabs: ['kql'],
    kqlSample: 'requests\n| where timestamp > ago(1h)\n| project timestamp, name, resultCode, duration\n| take 50',
  },
  'microsoft.insights/metricalerts': {
    label: 'Metric Alert', cat: 'monitor', icon: 'bell',
    highlights: [f('properties.description', 'Description'), f('properties.severity', 'Severity'), f('properties.enabled', 'Enabled'), f('properties.evaluationFrequency', 'Checks every'), f('properties.windowSize', 'Window')],
  },
  'microsoft.insights/scheduledqueryrules': { label: 'Log Alert', cat: 'monitor', icon: 'bell', highlights: [f('properties.description', 'Description'), f('properties.severity', 'Severity'), f('properties.enabled', 'Enabled')] },
  'microsoft.insights/activitylogalerts': { label: 'Activity Log Alert', cat: 'monitor', icon: 'bell', highlights: [f('properties.description', 'Description'), f('properties.enabled', 'Enabled')] },
  'microsoft.alertsmanagement/smartdetectoralertrules': { label: 'Smart Detection Alert', cat: 'monitor', icon: 'bell', highlights: [f('properties.description', 'Description'), f('properties.state', 'State')] },
  'microsoft.insights/actiongroups': {
    label: 'Action Group', cat: 'monitor', icon: 'users',
    highlights: [f('properties.groupShortName', 'Short name'), f('properties.enabled', 'Enabled')],
    tables: [{ path: 'properties.emailReceivers', title: 'Email receivers', cols: [['name', 'Name'], ['emailAddress', 'Email'], ['status', 'Status']] }, { path: 'properties.smsReceivers', title: 'SMS receivers', cols: [['name', 'Name'], ['phoneNumber', 'Phone'], ['status', 'Status']] }, { path: 'properties.webhookReceivers', title: 'Webhooks', cols: [['name', 'Name'], ['serviceUri', 'URL']] }],
  },
  'microsoft.portal/dashboards': { label: 'Dashboard', cat: 'monitor', icon: 'layout', sub: (r) => r.tags?.['hidden-title'] || 'Azure Portal dashboard' },

  'microsoft.network/virtualnetworks': {
    label: 'Virtual Network', cat: 'network', icon: 'network',
    highlights: [f('properties.addressSpace.addressPrefixes', 'Address space', { mono: true })],
    tables: [{ path: 'properties.subnets', title: 'Subnets', cols: [['name', 'Name'], ['properties.addressPrefix', 'Prefix'], ['properties.networkSecurityGroup.id', 'NSG', 'idname'], ['properties.routeTable.id', 'Route table', 'idname'], ['properties.delegations.0.properties.serviceName', 'Delegated to']] }],
  },
  'microsoft.network/networksecuritygroups': {
    label: 'Network Security Group', cat: 'network', icon: 'shield',
    tables: [{ path: 'properties.securityRules', title: 'Security rules', sort: 'properties.priority', cols: [['properties.priority', 'Priority'], ['name', 'Name'], ['properties.direction', 'Direction'], ['properties.access', 'Access', 'access'], ['properties.protocol', 'Protocol'], ['properties.sourceAddressPrefix', 'Source'], ['properties.destinationAddressPrefix', 'Destination'], ['properties.destinationPortRange', 'Port']] }],
  },
  'microsoft.network/routetables': {
    label: 'Route Table', cat: 'network', icon: 'route',
    highlights: [f('properties.disableBgpRoutePropagation', 'BGP propagation off')],
    tables: [{ path: 'properties.routes', title: 'Routes', cols: [['name', 'Name'], ['properties.addressPrefix', 'Prefix'], ['properties.nextHopType', 'Next hop'], ['properties.nextHopIpAddress', 'Next hop IP']] }],
  },
  'microsoft.network/privateendpoints': {
    label: 'Private Endpoint', cat: 'network', icon: 'plug',
    highlights: [f('properties.subnet.id', 'Subnet', { idname: true }), f('properties.privateLinkServiceConnections.0.properties.privateLinkServiceId', 'Connected to', { idname: true }), f('properties.privateLinkServiceConnections.0.properties.privateLinkServiceConnectionState.status', 'Connection')],
    tables: [{ path: 'properties.customDnsConfigs', title: 'DNS', cols: [['fqdn', 'FQDN'], ['ipAddresses', 'IP addresses']] }],
  },
  'microsoft.network/networkinterfaces': {
    label: 'Network Interface', cat: 'network', icon: 'cpu',
    tables: [{ path: 'properties.ipConfigurations', title: 'IP configurations', cols: [['name', 'Name'], ['properties.privateIPAddress', 'Private IP'], ['properties.privateIPAllocationMethod', 'Allocation'], ['properties.subnet.id', 'Subnet', 'idname']] }],
  },
  'microsoft.network/publicipaddresses': { label: 'Public IP', cat: 'network', icon: 'globe', highlights: [f('properties.ipAddress', 'IP address', { copy: true, mono: true })] },
  'microsoft.network/privatednszones': { label: 'Private DNS Zone', cat: 'network', icon: 'globe' },
  'microsoft.network/privatednszones/virtualnetworklinks': { label: 'DNS VNet Link', cat: 'network', icon: 'link' },
  'microsoft.network/networkwatchers': { label: 'Network Watcher', cat: 'network', icon: 'eye' },

  'microsoft.containerregistry/registries': {
    label: 'Container Registry', cat: 'compute', icon: 'container',
    highlights: [f('properties.loginServer', 'Login server', { copy: true, mono: true }), f('properties.adminUserEnabled', 'Admin user'), f('properties.publicNetworkAccess', 'Public access')],
    tabs: ['acr'],
  },
  'microsoft.app/containerapps': { label: 'Container App', cat: 'compute', icon: 'container', highlights: [f('properties.configuration.ingress.fqdn', 'URL', { copy: true, mono: true })] },
  'microsoft.app/managedenvironments': { label: 'Container Apps Env', cat: 'compute', icon: 'container' },
  'microsoft.web/sites': { label: 'App Service', cat: 'compute', icon: 'globe', highlights: [f('properties.defaultHostName', 'Host', { copy: true, mono: true }), f('properties.state', 'State')] },
  'microsoft.web/serverfarms': { label: 'App Service Plan', cat: 'compute', icon: 'server' },
  'microsoft.web/staticsites': { label: 'Static Web App', cat: 'compute', icon: 'globe', highlights: [f('properties.defaultHostname', 'Host', { copy: true, mono: true })] },
  'microsoft.compute/virtualmachines': { label: 'Virtual Machine', cat: 'compute', icon: 'monitor', highlights: [f('properties.hardwareProfile.vmSize', 'Size')] },
};

export function typeInfo(type = '') {
  const t = T[type.toLowerCase()];
  if (t) return t;
  const last = type.split('/').pop() || type;
  const pretty = last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  return { label: pretty, cat: 'other', icon: 'box', generic: true };
}

export const catOf = (type) => typeInfo(type).cat;
export const catInfo = (key) => CATEGORIES.find((c) => c.key === key) || CATEGORIES.at(-1);

/** Read "a.b.0.c" from an object; keys may contain spaces (e.g. endpoint names). */
export function getPath(obj, path) {
  if (!path) return obj;
  let cur = obj;
  const parts = path.split('.');
  for (let i = 0; i < parts.length; i++) {
    if (cur == null) return undefined;
    // keys with dots/spaces: try the longest matching key first
    let hit = false;
    for (let j = parts.length; j > i; j--) {
      const k = parts.slice(i, j).join('.');
      if (Object.prototype.hasOwnProperty.call(cur, k)) { cur = cur[k]; i = j - 1; hit = true; break; }
    }
    if (!hit) return undefined;
  }
  return cur;
}

export const nameFromId = (id) => (id ? String(id).split('/').pop() : '');
export const portalUrl = (id, tenantId) => `https://portal.azure.com/#@${tenantId || ''}/resource${id}`;
export const REGION = {
  southeastasia: 'Southeast Asia', eastasia: 'East Asia', global: 'Global', westeurope: 'West Europe', northeurope: 'North Europe',
  eastus: 'East US', eastus2: 'East US 2', westus: 'West US', westus2: 'West US 2', westus3: 'West US 3', centralus: 'Central US',
  japaneast: 'Japan East', japanwest: 'Japan West', australiaeast: 'Australia East', koreacentral: 'Korea Central', centralindia: 'Central India',
  uksouth: 'UK South', swedencentral: 'Sweden Central', francecentral: 'France Central', germanywestcentral: 'Germany West Central',
};
export const regionName = (r) => REGION[r] || r || '—';
