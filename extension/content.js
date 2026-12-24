/**
 * Follow the same polling cadence as Claude Quota Monitor Neo.
 * Detect response-completion signals on Codex web pages, then ask the worker
 * to read quota. Only refresh signals are sent; page text is never collected.
 */
(() => {
  const POLL_MS = 3 * 60 * 1000;
  const SETTLE_MS = 2000;
  const ASSISTANT_SELECTOR = '[data-message-author-role="assistant"], [data-testid*="assistant"], [class*="assistant-message"]';
  const GENERATING_SELECTOR = '[data-testid="stop-button"], [data-testid="stop-generating-button"], button[aria-label="Stop generating"]';

  let responseTimer;
  let retryTimer;
  let responseCount = 0;
  let generating = false;

  async function notify(message) {
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (message === 'page-response' && result?.retryAfter > 0) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => notify(message), result.retryAfter + 50);
      }
    } catch {
      // The extension may have been reloaded while this tab was open.
    }
  }

  function scheduleResponseRefresh() {
    clearTimeout(responseTimer);
    responseTimer = setTimeout(() => notify('page-response'), SETTLE_MS);
  }

  function inspectResponses(mutations) {
    const count = document.querySelectorAll(ASSISTANT_SELECTOR).length;
    const active = Boolean(document.querySelector(GENERATING_SELECTOR));

    const assistantChanged = mutations.some(mutation => {
      const element = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
      return Boolean(element?.closest?.(ASSISTANT_SELECTOR));
    });

    if (active) {
      clearTimeout(responseTimer);
      clearTimeout(retryTimer);
    } else if (generating || count > responseCount || assistantChanged) {
      scheduleResponseRefresh();
    }
    responseCount = count;
    generating = active;
  }

  responseCount = document.querySelectorAll(ASSISTANT_SELECTOR).length;
  generating = Boolean(document.querySelector(GENERATING_SELECTOR));
  new MutationObserver(inspectResponses).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-testid', 'aria-label', 'data-message-author-role']
  });

  notify('page-poll');
  setInterval(() => notify('page-poll'), POLL_MS);
})();
