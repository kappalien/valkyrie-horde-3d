import { ArcherClass } from './archer';
import { AssassinClass } from './assassin';
import { MageClass } from './mage';
import type { CharacterClassDefinition } from './types';

/**
 * 可擴充職業註冊表（Character Class Registry）
 *
 * 【未來如何新增第 4、第 5 個角色？】
 * 1. 在 `src/characters/` 新增一支實作 `CharacterClassDefinition` 的檔案（例如 `paladin.ts`）。
 * 2. 呼叫 `registerCharacterClass(PaladinClass)` 即可自動出現在開局選角畫面與戰鬥系統中，
 *    不需修改核心引擎、HUD 或敵人邏輯。
 */
class CharacterRegistryStore {
  private readonly registry = new Map<string, CharacterClassDefinition>();

  public register(def: CharacterClassDefinition): void {
    this.registry.set(def.id, def);
  }

  public getAll(): CharacterClassDefinition[] {
    return Array.from(this.registry.values());
  }

  public getById(id: string): CharacterClassDefinition {
    const found = this.registry.get(id);
    if (!found) {
      throw new Error(`找不到職業定義：${id}`);
    }
    return found;
  }
}

export const CharacterRegistry = new CharacterRegistryStore();

// 註冊預設三大女性職業
CharacterRegistry.register(MageClass);
CharacterRegistry.register(ArcherClass);
CharacterRegistry.register(AssassinClass);
