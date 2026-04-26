export const TRANSLATION_TASKS_STORAGE_KEY = "betterTranslatorDirect.translationTasks.v1";

const MAX_TASKS = 20;

function createTaskId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `task-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function loadTaskStore() {
  const stored = await chrome.storage.local.get(TRANSLATION_TASKS_STORAGE_KEY);
  const store = stored[TRANSLATION_TASKS_STORAGE_KEY];
  return store && typeof store === "object" && !Array.isArray(store) ? store : { tasks: [] };
}

async function saveTaskStore(store) {
  const tasks = Array.isArray(store.tasks) ? store.tasks : [];
  const trimmed = tasks
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .slice(0, MAX_TASKS);

  await chrome.storage.local.set({
    [TRANSLATION_TASKS_STORAGE_KEY]: {
      tasks: trimmed
    }
  });
}

export async function createTranslationTask({ tabId, sourceText, provider }) {
  const now = Date.now();
  const store = await loadTaskStore();
  const task = {
    id: createTaskId(),
    tabId,
    status: "running",
    sourceLength: String(sourceText || "").length,
    provider: provider || null,
    createdAt: now,
    updatedAt: now
  };

  store.tasks = [task, ...(Array.isArray(store.tasks) ? store.tasks : [])];
  await saveTaskStore(store);
  return task;
}

export async function updateTranslationTask(taskId, patch) {
  if (!taskId) {
    return null;
  }

  const store = await loadTaskStore();
  const tasks = Array.isArray(store.tasks) ? store.tasks : [];
  const index = tasks.findIndex((task) => task.id === taskId);
  if (index === -1) {
    return null;
  }

  tasks[index] = {
    ...tasks[index],
    ...patch,
    updatedAt: Date.now()
  };
  store.tasks = tasks;
  await saveTaskStore(store);
  return tasks[index];
}

export async function getRecentTranslationTasks() {
  const store = await loadTaskStore();
  return Array.isArray(store.tasks) ? store.tasks : [];
}
