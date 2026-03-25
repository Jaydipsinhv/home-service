/**
 * Simple Logger Utility
 * Provides consistent logging across the application
 */

const LOG_FORMAT: 'READABLE' | 'JSON' = 'READABLE';

type LogLevel = 'info' | 'warn' | 'error' | 'success' | 'debug';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  file: string;
  function: string;
  message: string;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
  data?: any;
  [key: string]: any;
}

interface Logger {
  info: (functionName: string, message: string | Error, additionalData?: any) => void;
  warn: (functionName: string, message: string | Error, additionalData?: any) => void;
  error: (functionName: string, error: string | Error, additionalData?: any) => void;
  success: (functionName: string, message: string | Error, additionalData?: any) => void;
  debug: (functionName: string, message: string | Error, additionalData?: any) => void;
}

function getLogEmoji(level: LogLevel): string {
  const emojis: Record<LogLevel, string> = {
    info: 'i',
    warn: '!',
    error: 'x',
    success: '+',
    debug: '?'
  };
  return emojis[level] || '';
}

function buildLogEntry(level: LogLevel, fileName: string, functionName: string, message: string | Error | any, additionalData: any = null): LogEntry {
  const logEntry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    file: fileName,
    function: functionName,
    message: typeof message === 'string' ? message : JSON.stringify(message)
  };

  if (message instanceof Error) {
    logEntry.message = message.message;
    logEntry.error = {
      name: message.name,
      message: message.message,
      stack: message.stack
    };
  }

  if (additionalData !== null && additionalData !== undefined) {
    if (additionalData instanceof Error) {
      logEntry.error = {
        name: additionalData.name,
        message: additionalData.message,
        stack: additionalData.stack
      };
    } else if (typeof additionalData === 'object') {
      Object.assign(logEntry, additionalData);
    } else {
      logEntry.data = additionalData;
    }
  }

  return logEntry;
}

function formatLogOutput(logEntry: LogEntry): string {
  if (LOG_FORMAT === 'JSON') {
    return JSON.stringify(logEntry);
  } else {
    const { timestamp, level, file, function: func, message, ...rest } = logEntry;
    const emoji = getLogEmoji(level);
    const prefix = `[${timestamp}] [${file}::${func}]`;
    const hasAdditionalData = Object.keys(rest).length > 0;
    if (hasAdditionalData) {
      return `${prefix} [${emoji}] ${message} ${JSON.stringify(rest)}`;
    } else {
      return `${prefix} [${emoji}] ${message}`;
    }
  }
}

export function logInfo(fileName: string, functionName: string, message: string | Error | any, additionalData: any = null): void {
  const logEntry = buildLogEntry('info', fileName, functionName, message, additionalData);
  console.log(formatLogOutput(logEntry));
}

export function logWarn(fileName: string, functionName: string, message: string | Error | any, additionalData: any = null): void {
  const logEntry = buildLogEntry('warn', fileName, functionName, message, additionalData);
  console.warn(formatLogOutput(logEntry));
}

export function logError(fileName: string, functionName: string, error: string | Error | any, additionalData: any = null): void {
  const logEntry = buildLogEntry('error', fileName, functionName, error, additionalData);
  console.error(formatLogOutput(logEntry));
}

export function logSuccess(fileName: string, functionName: string, message: string | Error | any, additionalData: any = null): void {
  const logEntry = buildLogEntry('success', fileName, functionName, message, additionalData);
  console.log(formatLogOutput(logEntry));
}

export function logDebug(fileName: string, functionName: string, message: string | Error | any, additionalData: any = null): void {
  const logEntry = buildLogEntry('debug', fileName, functionName, message, additionalData);
  console.log(formatLogOutput(logEntry));
}

export function createLogger(fileName: string): Logger {
  return {
    info: (functionName: string, message: string | Error, additionalData?: any) =>
      logInfo(fileName, functionName, message, additionalData),
    warn: (functionName: string, message: string | Error, additionalData?: any) =>
      logWarn(fileName, functionName, message, additionalData),
    error: (functionName: string, error: string | Error, additionalData?: any) =>
      logError(fileName, functionName, error, additionalData),
    success: (functionName: string, message: string | Error, additionalData?: any) =>
      logSuccess(fileName, functionName, message, additionalData),
    debug: (functionName: string, message: string | Error, additionalData?: any) =>
      logDebug(fileName, functionName, message, additionalData),
  };
}

export default {
  info: logInfo,
  warn: logWarn,
  error: logError,
  success: logSuccess,
  debug: logDebug,
  createLogger
};

