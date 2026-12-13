// stdout carries MCP protocol messages only, so send all console output to stderr.
// Must be the first import: loglevel binds console methods when loggers are created.
const toStderr = (...args: unknown[]): void => {
  console.error(...args);
};

console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;
console.warn = toStderr;
console.trace = toStderr;
