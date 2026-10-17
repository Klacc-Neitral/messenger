const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// У web и mobile разные версии React. Все мобильные библиотеки получают React этого workspace.
config.resolver.resolveRequest = (context, moduleName, platform) => context.resolveRequest(
  moduleName === 'react' || moduleName.startsWith('react/')
    ? { ...context, originModulePath: path.join(__dirname, 'index.js') }
    : context,
  moduleName,
  platform,
);

module.exports = config;
