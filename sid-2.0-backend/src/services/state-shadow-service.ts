/**
 * State Shadow Service
 * 
 * Manages browser state shadows for each user/device pair
 * Handles state synchronization using JSON-Patch (RFC 6902)
 */

import { BrowserStateShadow } from '../websocket/protocol.js';
import { logger } from '../config/logger.js';

// ============= JSON-Patch Operations =============

interface JSONPatchOperation {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  value?: any;
  from?: string;
}

// ============= State Shadow Service =============

export class StateShadowService {
  private stateShadows: Map<string, BrowserStateShadow> = new Map();

  /**
   * Get state shadow key
   */
  private getKey(userId: string, deviceId: string): string {
    return `${userId}:${deviceId}`;
  }

  /**
   * Get state shadow for user/device
   */
  getStateShadow(userId: string, deviceId: string): BrowserStateShadow | null {
    const key = this.getKey(userId, deviceId);
    return this.stateShadows.get(key) || null;
  }

  /**
   * Set full state shadow (initial sync or full refresh)
   */
  setStateShadow(userId: string, deviceId: string, state: BrowserStateShadow): void {
    const key = this.getKey(userId, deviceId);
    this.stateShadows.set(key, state);
    logger.debug({ userId, deviceId }, 'State shadow updated (full sync)');
  }

  /**
   * Apply JSON-Patch operations to state shadow
   */
  applyPatch(
    userId: string,
    deviceId: string,
    patches: JSONPatchOperation[]
  ): boolean {
    const key = this.getKey(userId, deviceId);
    const state = this.stateShadows.get(key);

    if (!state) {
      logger.warn({ userId, deviceId }, 'Cannot apply patch: state shadow does not exist');
      return false;
    }

    try {
      const updatedState = this.applyPatchesToState(state, patches);
      this.stateShadows.set(key, updatedState);
      logger.debug({ userId, deviceId, patchCount: patches.length }, 'State shadow updated (patch)');
      return true;
    } catch (error: any) {
      logger.error({ error: error.message, userId, deviceId }, 'Failed to apply state patch');
      return false;
    }
  }

  /**
   * Apply patches to state object
   */
  private applyPatchesToState(
    state: BrowserStateShadow,
    patches: JSONPatchOperation[]
  ): BrowserStateShadow {
    // Deep clone state to avoid mutation
    const newState = JSON.parse(JSON.stringify(state)) as BrowserStateShadow;

    for (const patch of patches) {
      this.applySinglePatch(newState, patch);
    }

    return newState;
  }

  /**
   * Apply a single patch operation
   */
  private applySinglePatch(state: any, patch: JSONPatchOperation): void {
    const pathParts = patch.path.split('/').filter(p => p !== '');
    
    switch (patch.op) {
      case 'add':
        this.addOperation(state, pathParts, patch.value);
        break;
      case 'remove':
        this.removeOperation(state, pathParts);
        break;
      case 'replace':
        this.replaceOperation(state, pathParts, patch.value);
        break;
      case 'move':
        if (patch.from) {
          const fromParts = patch.from.split('/').filter(p => p !== '');
          this.moveOperation(state, fromParts, pathParts);
        }
        break;
      case 'copy':
        if (patch.from) {
          const fromParts = patch.from.split('/').filter(p => p !== '');
          this.copyOperation(state, fromParts, pathParts);
        }
        break;
      case 'test':
        // Test operation - verify value matches
        const currentValue = this.getPathValue(state, pathParts);
        if (JSON.stringify(currentValue) !== JSON.stringify(patch.value)) {
          throw new Error(`Test operation failed: value mismatch at ${patch.path}`);
        }
        break;
      default:
        throw new Error(`Unknown patch operation: ${(patch as any).op}`);
    }
  }

  /**
   * Get value at path
   */
  private getPathValue(obj: any, pathParts: string[]): any {
    let current = obj;
    for (const part of pathParts) {
      if (current === null || current === undefined) {
        return undefined;
      }
      current = current[part];
    }
    return current;
  }

  /**
   * Set value at path
   */
  private _setPathValue(obj: any, pathParts: string[], value: any): void {
    if (pathParts.length === 0) {
      return;
    }

    let current = obj;
    for (let i = 0; i < pathParts.length - 1; i++) {
      const part = pathParts[i];
      if (current[part] === null || current[part] === undefined) {
        current[part] = {};
      }
      current = current[part];
    }

    const lastPart = pathParts[pathParts.length - 1];
    
    // Handle array index (- means append)
    if (lastPart === '-' && Array.isArray(current)) {
      current.push(value);
    } else {
      current[lastPart] = value;
    }
  }

  /**
   * Add operation
   */
  private addOperation(obj: any, pathParts: string[], value: any): void {
    if (pathParts.length === 0) {
      throw new Error('Cannot add to root');
    }

    const lastPart = pathParts[pathParts.length - 1];
    const parentParts = pathParts.slice(0, -1);
    const parent = this.getPathValue(obj, parentParts);

    if (parent === undefined || parent === null) {
      throw new Error(`Cannot add: parent path does not exist`);
    }

    if (lastPart === '-') {
      // Append to array
      if (!Array.isArray(parent)) {
        throw new Error('Cannot append: parent is not an array');
      }
      parent.push(value);
    } else {
      // Set property
      if (Array.isArray(parent) && !isNaN(Number(lastPart))) {
        // Insert at index
        const index = Number(lastPart);
        parent.splice(index, 0, value);
      } else {
        parent[lastPart] = value;
      }
    }
  }

  /**
   * Remove operation
   */
  private removeOperation(obj: any, pathParts: string[]): void {
    if (pathParts.length === 0) {
      throw new Error('Cannot remove root');
    }

    const lastPart = pathParts[pathParts.length - 1];
    const parentParts = pathParts.slice(0, -1);
    const parent = this.getPathValue(obj, parentParts);

    if (parent === undefined || parent === null) {
      throw new Error(`Cannot remove: parent path does not exist`);
    }

    if (Array.isArray(parent) && !isNaN(Number(lastPart))) {
      const index = Number(lastPart);
      parent.splice(index, 1);
    } else {
      delete parent[lastPart];
    }
  }

  /**
   * Replace operation
   */
  private replaceOperation(obj: any, pathParts: string[], value: any): void {
    if (pathParts.length === 0) {
      throw new Error('Cannot replace root');
    }

    const lastPart = pathParts[pathParts.length - 1];
    const parentParts = pathParts.slice(0, -1);
    const parent = this.getPathValue(obj, parentParts);

    if (parent === undefined || parent === null) {
      throw new Error(`Cannot replace: parent path does not exist`);
    }

    if (Array.isArray(parent) && !isNaN(Number(lastPart))) {
      const index = Number(lastPart);
      parent[index] = value;
    } else {
      parent[lastPart] = value;
    }
  }

  /**
   * Move operation
   */
  private moveOperation(obj: any, fromParts: string[], toParts: string[]): void {
    const value = this.getPathValue(obj, fromParts);
    if (value === undefined) {
      throw new Error(`Cannot move: source path does not exist`);
    }

    // Remove from source
    this.removeOperation(obj, fromParts);
    
    // Add to destination
    this.addOperation(obj, toParts, value);
  }

  /**
   * Copy operation
   */
  private copyOperation(obj: any, fromParts: string[], toParts: string[]): void {
    const value = this.getPathValue(obj, fromParts);
    if (value === undefined) {
      throw new Error(`Cannot copy: source path does not exist`);
    }

    // Deep clone value
    const clonedValue = JSON.parse(JSON.stringify(value));
    
    // Add to destination
    this.addOperation(obj, toParts, clonedValue);
  }

  /**
   * Clear state shadow (on disconnect)
   */
  clearStateShadow(userId: string, deviceId: string): void {
    const key = this.getKey(userId, deviceId);
    this.stateShadows.delete(key);
    logger.debug({ userId, deviceId }, 'State shadow cleared');
  }

  /**
   * Get all state shadows (for debugging/admin)
   */
  getAllStateShadows(): Map<string, BrowserStateShadow> {
    return new Map(this.stateShadows);
  }
}

// ============= Singleton Instance =============

let stateShadowService: StateShadowService | null = null;

export function getStateShadowService(): StateShadowService {
  if (!stateShadowService) {
    stateShadowService = new StateShadowService();
  }
  return stateShadowService;
}


