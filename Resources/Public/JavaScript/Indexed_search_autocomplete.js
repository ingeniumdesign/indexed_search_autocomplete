class IndexSearchAutoComplete {
    constructor() {
        this.selector = 'input.search, input.tx-indexedsearch-searchbox-sword, input.indexed-search-autocomplete-sword';
        this.states = new WeakMap();
        this.active = new Set();
        this.seq = 0;

        document.querySelectorAll(this.selector).forEach((input) => this.getState(input));
        document.addEventListener('focusin', (event) => this.stateFor(event));
        document.addEventListener('compositionstart', (event) => {
            const state = this.stateFor(event);
            if (state) {
                this.close(state);
                state.composing = true;
            }
        });
        document.addEventListener('compositionend', (event) => {
            const state = this.stateFor(event);
            if (state) {
                state.composing = false;
                this.update(state);
            }
        });
        document.addEventListener('input', (event) => {
            const state = this.stateFor(event);
            if (state && !state.composing && !event.isComposing) {
                this.update(state);
            }
        });
        document.addEventListener('keydown', (event) => this.onKeyDown(event));
        document.addEventListener('focusout', (event) => {
            for (const state of this.active) {
                if (this.contains(state, event.target) && !this.contains(state, event.relatedTarget)) {
                    this.close(state);
                }
            }
        });
        document.addEventListener('pointerdown', (event) => {
            for (const state of this.active) {
                if (!this.contains(state, event.target)) {
                    this.close(state);
                } else if (event.button === 0 && state.mode === 'word' && this.optionAt(state, event.target)) {
                    // Keep the input focused until the option's click selects the word.
                    event.preventDefault();
                }
            }
        });
        document.addEventListener('click', (event) => this.onClick(event));
        document.addEventListener('auxclick', (event) => this.onClick(event));
    }

    stateFor(event) {
        return event.target.matches?.(this.selector) ? this.getState(event.target) : null;
    }

    findResults(input) {
        const form = input.closest('form');
        for (let scope = input.parentElement; scope; scope = scope.parentElement) {
            // Once another search field shares this scope, a box can no longer be
            // assigned to this input without risking another field's suggestions.
            if (scope.querySelectorAll(this.selector).length !== 1) {
                break;
            }
            const boxes = [...scope.querySelectorAll('.search-autocomplete-results')]
                .filter((box) => box.closest('form') === form);
            if (boxes.length) {
                return boxes.length === 1 ? boxes[0] : null;
            }
            if (scope === form || scope === document.body) {
                break;
            }
        }
        return null;
    }

    getState(input) {
        const box = this.findResults(input);
        const previous = this.states.get(input);
        if (previous?.box === box) {
            return previous;
        }
        if (previous) {
            this.close(previous);
            for (const [name, value] of previous.attributes) {
                if (value === null) input.removeAttribute(name);
                else input.setAttribute(name, value);
            }
            this.states.delete(input);
        }
        if (!box) {
            return null;
        }

        const attributes = new Map();
        for (const [name, value] of Object.entries({
            autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false'
        })) {
            attributes.set(name, input.getAttribute(name));
            input.setAttribute(name, value);
        }
        for (const name of ['aria-controls', 'aria-activedescendant']) {
            attributes.set(name, input.getAttribute(name));
            input.removeAttribute(name);
        }
        const state = {
            input, box, attributes, listId: 'isac-' + (++this.seq),
            timer: null, controller: null, query: null, renderedQuery: null, mode: null, composing: false
        };
        this.states.set(input, state);
        return state;
    }

    contains({ input, box }, element) {
        return element === input || (element instanceof Node && box.contains(element));
    }

    optionAt({ box }, element) {
        const option = element.closest?.('li');
        return option && box.contains(option) ? option : null;
    }

    current({ input, box, renderedQuery, composing }) {
        return !composing && renderedQuery !== null && renderedQuery === input.value.trim()
            && box.isConnected && box.style.display !== 'none';
    }

    clearHighlight({ input, box }) {
        const current = box.querySelector('li.highlighted');
        if (current) {
            current.classList.remove('highlighted');
            current.removeAttribute('aria-selected');
        }
        input.removeAttribute('aria-activedescendant');
    }

    cancelPending(state) {
        clearTimeout(state.timer);
        state.timer = null;
        const controller = state.controller;
        state.controller = null;
        controller?.abort();
        state.box.classList.remove('autocomplete_searching');
    }

    close(state) {
        this.cancelPending(state);
        this.active.delete(state);
        state.query = null;
        state.renderedQuery = null;
        const { input, box } = state;
        box.replaceChildren();
        box.style.display = 'none';
        box.classList.remove('results');
        box.classList.add('no-results');
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-controls');
        input.removeAttribute('aria-activedescendant');
    }

    selectWord(state, option) {
        const { input, box } = state;
        input.value = option.textContent.trim();
        this.close(state);
        if (box.dataset.searchonclick === 'true' && input.form) {
            const prototype = HTMLFormElement.prototype;
            const submit = prototype.requestSubmit || prototype.submit;
            submit.call(input.form);
        }
    }

    onClick(event) {
        for (const state of this.active) {
            if (!this.contains(state, event.target)) {
                this.close(state);
                continue;
            }
            const option = this.optionAt(state, event.target);
            if (!option) {
                continue;
            }
            if (!this.current(state)) {
                event.preventDefault();
            } else if (state.mode === 'word' && event.type === 'click') {
                this.selectWord(state, option);
            }
            // Link options use native anchor behavior, including modifiers and middle clicks.
        }
    }

    onKeyDown(event) {
        if (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key) || event.isComposing || event.keyCode === 229) {
            return;
        }
        if (event.key === 'Escape') {
            for (const state of this.active) {
                if (!state.composing && this.contains(state, event.target)) {
                    event.preventDefault();
                    if (event.target !== state.input) {
                        state.input.focus({ preventScroll: true });
                    }
                    this.close(state);
                    break;
                }
            }
            return;
        }
        const state = this.stateFor(event);
        if (!state || !this.current(state)) {
            return;
        }

        const { input, box } = state;
        const highlighted = box.querySelector('li.highlighted');
        if (event.key === 'Enter') {
            if (highlighted) {
                event.preventDefault();
                if (state.mode === 'word') {
                    this.selectWord(state, highlighted);
                } else {
                    highlighted.querySelector('a.navigate-on-enter')?.click();
                }
            }
            return;
        }
        const option = event.key === 'ArrowUp'
            ? highlighted?.previousElementSibling || box.querySelector('li:last-child')
            : highlighted?.nextElementSibling || box.querySelector('li:first-child');
        if (option) {
            event.preventDefault();
            this.clearHighlight(state);
            option.classList.add('highlighted');
            option.setAttribute('aria-selected', 'true');
            input.setAttribute('aria-activedescendant', option.id);
        }
    }

    positiveInteger(value, fallback) {
        const raw = value?.trim() ?? '';
        const number = Number(raw);
        return /^\d+$/.test(raw) && Number.isSafeInteger(number) && number > 0 ? number : fallback;
    }

    update(state) {
        const { input, box } = state;
        const query = input.value.trim();
        const minimum = this.positiveInteger(box.dataset.minlength, 3);
        if (query.length < minimum) {
            this.close(state);
            return;
        }
        this.clearHighlight(state);
        if (query === state.query) {
            return;
        }

        this.cancelPending(state);
        state.query = query;
        state.renderedQuery = null;
        this.active.add(state);
        state.timer = setTimeout(() => this.performQuery(state, query), 250);
    }

    nameList(input, list) {
        if (list.hasAttribute('aria-label') || list.hasAttribute('aria-labelledby')) {
            return;
        }
        const by = input.getAttribute('aria-labelledby')?.trim();
        if (by && by.split(/\s+/).some((id) => document.getElementById(id))) {
            list.setAttribute('aria-labelledby', by);
            return;
        }
        const labels = [...(input.labels || [])].map((label) => label.textContent.trim()).filter(Boolean);
        list.setAttribute('aria-label', input.getAttribute('aria-label')?.trim() || labels.join(' ') || 'Search suggestions');
    }

    async performQuery(state, query) {
        const { input, box } = state;
        state.timer = null;
        if (!input.isConnected || !box.isConnected || input.value.trim() !== query) {
            this.close(state);
            return;
        }
        const url = box.dataset.searchurl;
        if (!url) {
            console.error('No data-searchurl defined on .search-autocomplete-results');
            this.close(state);
            return;
        }
        const controller = new AbortController();
        state.controller = controller;
        const mode = box.dataset.mode || 'word';
        box.classList.add('autocomplete_searching');
        box.style.display = '';

        const formData = new FormData();
        formData.append('s', query);
        formData.append('m', mode);
        formData.append('mr', String(this.positiveInteger(box.dataset.maxresults, 10)));
        try {
            const response = await fetch(url, {
                method: 'POST', body: formData, cache: 'no-store', signal: controller.signal
            });
            if (!response.ok) {
                throw new Error('Network response was not ok');
            }
            const data = await response.text();
            if (state.controller !== controller) {
                return;
            }
            if (!input.isConnected || !box.isConnected || input.value.trim() !== query) {
                this.close(state);
                return;
            }
            state.controller = null;
            box.classList.remove('autocomplete_searching');
            box.innerHTML = data;
            const list = box.querySelector('ul');
            const items = list?.querySelectorAll('li');
            if (!items?.length) {
                this.close(state);
                return;
            }
            list.id = state.listId;
            this.nameList(input, list);
            items.forEach((option, i) => { option.id = state.listId + '-opt-' + i; });
            state.mode = mode;
            state.renderedQuery = query;
            box.classList.remove('no-results');
            box.classList.add('results');
            input.setAttribute('aria-controls', state.listId);
            input.setAttribute('aria-expanded', 'true');
        } catch (error) {
            if (state.controller !== controller) {
                return;
            }
            if (error.name !== 'AbortError') {
                console.error('Autocomplete request failed:', error);
            }
            this.close(state);
        }
    }
}

const initIndexedSearchAutocomplete = () => new IndexSearchAutoComplete();
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initIndexedSearchAutocomplete, { once: true });
} else {
    initIndexedSearchAutocomplete();
}
