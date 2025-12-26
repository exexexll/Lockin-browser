/**
 * Extension Preload Script
 * 
 * This script is injected into extension contexts to provide the Chrome API bridge.
 * It creates the window.electronAPI object that allows extensions to communicate
 * with the main process for Chrome API polyfills.
 */

const { contextBridge, ipcRenderer } = require('electron');

// Create the electronAPI bridge for extension contexts
const electronAPI = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  send: (channel, ...args) => ipcRenderer.send(channel, ...args),
  on: (channel, callback) => {
    const subscription = (event, ...args) => callback(...args);
    ipcRenderer.on(channel, subscription);
    return () => ipcRenderer.removeListener(channel, subscription);
  },
  once: (channel, callback) => {
    ipcRenderer.once(channel, (event, ...args) => callback(...args));
  },
  sendSync: (channel, ...args) => ipcRenderer.sendSync(channel, ...args),
};

// Try to use contextBridge if available (safer)
try {
  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
} catch (e) {
  // Fallback: directly assign to window (for extension contexts where contextBridge might not work)
  window.electronAPI = electronAPI;
}

// Add synchronous IPC for chrome.runtime.getManifest and chrome.i18n
window.__chromeApiSync = {
  getManifest: () => ipcRenderer.sendSync('chrome:runtime:getManifest'),
  getMessage: (name, subs) => ipcRenderer.sendSync('chrome:i18n:getMessage', name, subs),
  getUILanguage: () => ipcRenderer.sendSync('chrome:i18n:getUILanguage'),
};

// Chrome API Polyfills (inline for immediate availability)
(function() {
  if (typeof chrome === 'undefined') {
    console.warn('[ExtensionPreload] chrome object not found');
    return;
  }
  
  // Store original runtime for safe extension calls
  const originalRuntime = chrome.runtime;
  
  // Polyfill chrome.runtime.getManifest if not working
  if (chrome.runtime && !chrome.runtime.getManifest) {
    chrome.runtime.getManifest = function() {
      try {
        return window.__chromeApiSync?.getManifest() || {};
      } catch (e) {
        return {};
      }
    };
  }
  
  // Polyfill chrome.i18n.getMessage for extensions that use it
  if (!chrome.i18n || !chrome.i18n.getMessage) {
    chrome.i18n = chrome.i18n || {};
    chrome.i18n.getMessage = function(messageName, substitutions) {
      try {
        return window.__chromeApiSync?.getMessage(messageName, substitutions) || messageName;
      } catch (e) {
        return messageName;
      }
    };
    chrome.i18n.getUILanguage = function() {
      try {
        return window.__chromeApiSync?.getUILanguage() || 'en';
      } catch (e) {
        return 'en';
      }
    };
    chrome.i18n.detectLanguage = function(text, callback) {
      callback && callback({ isReliable: true, languages: [{ language: 'en', percentage: 100 }] });
    };
    chrome.i18n.getAcceptLanguages = function(callback) {
      callback && callback(['en']);
    };
  }
  
  // Polyfill chrome.contextMenus
  if (!chrome.contextMenus) {
    chrome.contextMenus = {
      create: function(properties, callback) {
        window.electronAPI?.invoke('chrome-api:contextMenus:create', properties)
          .then(id => callback && callback(id))
          .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
      },
      update: function(id, properties, callback) {
        window.electronAPI?.invoke('chrome-api:contextMenus:update', id, properties)
          .then(() => callback && callback())
          .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
      },
      remove: function(id, callback) {
        window.electronAPI?.invoke('chrome-api:contextMenus:remove', id)
          .then(() => callback && callback())
          .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
      },
      removeAll: function(callback) {
        window.electronAPI?.invoke('chrome-api:contextMenus:removeAll')
          .then(() => callback && callback())
          .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
      },
      onClicked: {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      },
      onRemoved: {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      }
    };
  }
  
  // Polyfill chrome.storage if needed (Electron should provide this natively, but add fallback)
  if (!chrome.storage) {
    const createStorageArea = (areaName) => ({
      get: function(keys, callback) {
        window.electronAPI?.invoke('chrome:storage:get', areaName, keys)
          .then(result => callback && callback(result))
          .catch(() => callback && callback({}));
      },
      set: function(items, callback) {
        window.electronAPI?.invoke('chrome:storage:set', areaName, items)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      remove: function(keys, callback) {
        window.electronAPI?.invoke('chrome:storage:remove', areaName, keys)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      clear: function(callback) {
        window.electronAPI?.invoke('chrome:storage:clear', areaName)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      getBytesInUse: function(keys, callback) {
        callback && callback(0);
      },
      onChanged: {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      }
    });
    
    chrome.storage = {
      local: createStorageArea('local'),
      sync: createStorageArea('sync'),
      session: createStorageArea('session'),
      managed: createStorageArea('managed'),
      onChanged: {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      }
    };
  }
  
  // Polyfill chrome.tabs if needed
  if (!chrome.tabs) {
    chrome.tabs = {
      query: function(queryInfo, callback) {
        window.electronAPI?.invoke('chrome:tabs:query', queryInfo)
          .then(tabs => callback && callback(tabs))
          .catch(() => callback && callback([]));
      },
      get: function(tabId, callback) {
        window.electronAPI?.invoke('chrome:tabs:get', tabId)
          .then(tab => callback && callback(tab))
          .catch(() => callback && callback(null));
      },
      getCurrent: function(callback) {
        window.electronAPI?.invoke('chrome:tabs:getCurrent')
          .then(tab => callback && callback(tab))
          .catch(() => callback && callback(null));
      },
      create: function(createProperties, callback) {
        window.electronAPI?.invoke('chrome:tabs:create', createProperties)
          .then(tab => callback && callback(tab))
          .catch(() => callback && callback(null));
      },
      update: function(tabId, updateProperties, callback) {
        if (typeof tabId === 'object') {
          updateProperties = tabId;
          tabId = null;
        }
        window.electronAPI?.invoke('chrome:tabs:update', tabId, updateProperties)
          .then(tab => callback && callback(tab))
          .catch(() => callback && callback(null));
      },
      remove: function(tabIds, callback) {
        window.electronAPI?.invoke('chrome:tabs:remove', tabIds)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      sendMessage: function(tabId, message, options, callback) {
        if (typeof options === 'function') {
          callback = options;
          options = {};
        }
        window.electronAPI?.invoke('chrome:tabs:sendMessage', tabId, message, options)
          .then(response => callback && callback(response))
          .catch(() => callback && callback());
      },
      insertCSS: function(tabId, details, callback) {
        if (typeof tabId === 'object') {
          details = tabId;
          tabId = null;
        }
        window.electronAPI?.invoke('chrome:tabs:insertCSS', tabId, details)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      executeScript: function(tabId, details, callback) {
        if (typeof tabId === 'object') {
          details = tabId;
          tabId = null;
        }
        window.electronAPI?.invoke('chrome:tabs:executeScript', tabId, details)
          .then(results => callback && callback(results))
          .catch(() => callback && callback([]));
      },
      onCreated: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onUpdated: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onRemoved: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onActivated: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onHighlighted: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onMoved: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onAttached: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onDetached: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onReplaced: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onZoomChange: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
    };
  }
  
  // Polyfill chrome.windows if needed
  if (!chrome.windows) {
    chrome.windows = {
      get: function(windowId, getInfo, callback) {
        if (typeof getInfo === 'function') {
          callback = getInfo;
          getInfo = {};
        }
        window.electronAPI?.invoke('chrome:windows:get', windowId, getInfo)
          .then(win => callback && callback(win))
          .catch(() => callback && callback(null));
      },
      getCurrent: function(getInfo, callback) {
        if (typeof getInfo === 'function') {
          callback = getInfo;
          getInfo = {};
        }
        window.electronAPI?.invoke('chrome:windows:getCurrent', getInfo)
          .then(win => callback && callback(win))
          .catch(() => callback && callback(null));
      },
      getLastFocused: function(getInfo, callback) {
        if (typeof getInfo === 'function') {
          callback = getInfo;
          getInfo = {};
        }
        window.electronAPI?.invoke('chrome:windows:getLastFocused', getInfo)
          .then(win => callback && callback(win))
          .catch(() => callback && callback(null));
      },
      getAll: function(getInfo, callback) {
        if (typeof getInfo === 'function') {
          callback = getInfo;
          getInfo = {};
        }
        window.electronAPI?.invoke('chrome:windows:getAll', getInfo)
          .then(windows => callback && callback(windows))
          .catch(() => callback && callback([]));
      },
      create: function(createData, callback) {
        window.electronAPI?.invoke('chrome:windows:create', createData)
          .then(win => callback && callback(win))
          .catch(() => callback && callback(null));
      },
      update: function(windowId, updateInfo, callback) {
        window.electronAPI?.invoke('chrome:windows:update', windowId, updateInfo)
          .then(win => callback && callback(win))
          .catch(() => callback && callback(null));
      },
      remove: function(windowId, callback) {
        window.electronAPI?.invoke('chrome:windows:remove', windowId)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      WINDOW_ID_NONE: -1,
      WINDOW_ID_CURRENT: -2,
      onCreated: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onRemoved: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onFocusChanged: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onBoundsChanged: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
    };
  }
  
  // Polyfill chrome.action/chrome.browserAction
  const actionPolyfill = {
    setIcon: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:setIcon', details)
        .then(() => callback && callback())
        .catch(() => callback && callback());
    },
    setTitle: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:setTitle', details)
        .then(() => callback && callback())
        .catch(() => callback && callback());
    },
    getTitle: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:getTitle', details)
        .then(title => callback && callback(title))
        .catch(() => callback && callback(''));
    },
    setBadgeText: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:setBadgeText', details)
        .then(() => callback && callback())
        .catch(() => callback && callback());
    },
    getBadgeText: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:getBadgeText', details)
        .then(text => callback && callback(text))
        .catch(() => callback && callback(''));
    },
    setBadgeBackgroundColor: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:setBadgeBackgroundColor', details)
        .then(() => callback && callback())
        .catch(() => callback && callback());
    },
    getBadgeBackgroundColor: function(details, callback) {
      callback && callback([0, 0, 0, 255]);
    },
    setPopup: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:setPopup', details)
        .then(() => callback && callback())
        .catch(() => callback && callback());
    },
    getPopup: function(details, callback) {
      window.electronAPI?.invoke('chrome:action:getPopup', details)
        .then(popup => callback && callback(popup))
        .catch(() => callback && callback(''));
    },
    openPopup: function(callback) {
      callback && callback();
    },
    enable: function(tabId, callback) {
      callback && callback();
    },
    disable: function(tabId, callback) {
      callback && callback();
    },
    isEnabled: function(details, callback) {
      callback && callback(true);
    },
    onClicked: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
  };
  
  if (!chrome.action) {
    chrome.action = actionPolyfill;
  }
  if (!chrome.browserAction) {
    chrome.browserAction = actionPolyfill;
  }
  
  // Polyfill chrome.permissions
  if (!chrome.permissions) {
    chrome.permissions = {
      contains: function(permissions, callback) {
        callback && callback(true);
      },
      request: function(permissions, callback) {
        callback && callback(true);
      },
      remove: function(permissions, callback) {
        callback && callback(true);
      },
      getAll: function(callback) {
        callback && callback({ permissions: [], origins: [] });
      },
      onAdded: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
      onRemoved: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
    };
  }
  
  // Polyfill chrome.commands
  if (!chrome.commands) {
    chrome.commands = {
      getAll: function(callback) {
        window.electronAPI?.invoke('chrome-api:commands:getAll')
          .then(commands => callback && callback(commands))
          .catch(() => callback && callback([]));
      },
      onCommand: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
    };
  }
  
  // Polyfill chrome.scripting for MV3
  if (!chrome.scripting) {
    chrome.scripting = {
      executeScript: function(injection, callback) {
        window.electronAPI?.invoke('chrome:scripting:executeScript', injection)
          .then(results => callback && callback(results))
          .catch(() => callback && callback([]));
      },
      insertCSS: function(injection, callback) {
        window.electronAPI?.invoke('chrome:scripting:insertCSS', injection)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      removeCSS: function(injection, callback) {
        window.electronAPI?.invoke('chrome:scripting:removeCSS', injection)
          .then(() => callback && callback())
          .catch(() => callback && callback());
      },
      registerContentScripts: function(scripts, callback) {
        callback && callback();
      },
      unregisterContentScripts: function(filter, callback) {
        callback && callback();
      },
      getRegisteredContentScripts: function(filter, callback) {
        callback && callback([]);
      },
      updateContentScripts: function(scripts, callback) {
        callback && callback();
      }
    };
  }
  
  // Polyfill chrome.declarativeNetRequest for MV3
  if (!chrome.declarativeNetRequest) {
    chrome.declarativeNetRequest = {
      updateDynamicRules: function(options, callback) {
        callback && callback();
      },
      getDynamicRules: function(callback) {
        callback && callback([]);
      },
      updateSessionRules: function(options, callback) {
        callback && callback();
      },
      getSessionRules: function(callback) {
        callback && callback([]);
      },
      updateEnabledRulesets: function(options, callback) {
        callback && callback();
      },
      getEnabledRulesets: function(callback) {
        callback && callback([]);
      },
      getAvailableStaticRuleCount: function(callback) {
        callback && callback(5000);
      },
      isRegexSupported: function(regexOptions, callback) {
        callback && callback({ isSupported: true });
      },
      setExtensionActionOptions: function(options, callback) {
        callback && callback();
      },
      MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES: 5000,
      MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 50,
      GETMATCHEDRULES_QUOTA_INTERVAL: 10,
      MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL: 20,
      DYNAMIC_RULESET_ID: '_dynamic',
      SESSION_RULESET_ID: '_session',
      onRuleMatchedDebug: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
    };
  }
  
  // Polyfill chrome.sidePanel for MV3
  if (!chrome.sidePanel) {
    chrome.sidePanel = {
      setOptions: function(options, callback) {
        callback && callback();
      },
      getOptions: function(options, callback) {
        callback && callback({ enabled: false });
      },
      open: function(options, callback) {
        callback && callback();
      },
      setPanelBehavior: function(behavior, callback) {
        callback && callback();
      },
      getPanelBehavior: function(callback) {
        callback && callback({ openPanelOnActionClick: false });
      }
    };
  }
  
  // Ensure runtime has all needed methods
  if (chrome.runtime) {
    // Polyfill sendMessage if missing
    if (!chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage = function(extensionId, message, options, callback) {
        if (typeof extensionId === 'object') {
          callback = options;
          options = message;
          message = extensionId;
          extensionId = null;
        }
        if (typeof options === 'function') {
          callback = options;
          options = {};
        }
        window.electronAPI?.invoke('chrome:runtime:sendMessage', extensionId, message, options)
          .then(response => callback && callback(response))
          .catch(() => callback && callback());
      };
    }
    
    // Polyfill connect if missing
    if (!chrome.runtime.connect) {
      chrome.runtime.connect = function(extensionId, connectInfo) {
        if (typeof extensionId === 'object') {
          connectInfo = extensionId;
          extensionId = null;
        }
        return {
          name: connectInfo?.name || '',
          sender: {},
          postMessage: function(msg) { console.log('[Port] postMessage:', msg); },
          disconnect: function() { console.log('[Port] disconnect'); },
          onMessage: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } },
          onDisconnect: { addListener: function() {}, removeListener: function() {}, hasListener: function() { return false; } }
        };
      };
    }
    
    // Polyfill getBackgroundPage if missing
    if (!chrome.runtime.getBackgroundPage) {
      chrome.runtime.getBackgroundPage = function(callback) {
        callback && callback(window);
      };
    }
    
    // Polyfill openOptionsPage if missing  
    if (!chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage = function(callback) {
        window.electronAPI?.invoke('chrome:runtime:openOptionsPage')
          .then(() => callback && callback())
          .catch(() => callback && callback());
      };
    }
    
    // Ensure onMessage exists
    if (!chrome.runtime.onMessage) {
      chrome.runtime.onMessage = {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      };
    }
    
    // Ensure onInstalled exists
    if (!chrome.runtime.onInstalled) {
      chrome.runtime.onInstalled = {
        addListener: function(callback) { 
          // Call immediately for extensions expecting this
          setTimeout(() => callback && callback({ reason: 'install' }), 100);
        },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      };
    }
    
    // Ensure onStartup exists
    if (!chrome.runtime.onStartup) {
      chrome.runtime.onStartup = {
        addListener: function(callback) { },
        removeListener: function(callback) { },
        hasListener: function(callback) { return false; }
      };
    }
  }
  
  console.log('[ExtensionPreload] Chrome API polyfills loaded');
})();

