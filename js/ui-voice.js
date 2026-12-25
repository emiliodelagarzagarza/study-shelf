// (study) For a screen reader: which book and pages lie open, what is written on them, and the book in front on the shelf.
// The book is a picture, so all of it is written beside the picture, out of sight. Only while a screen reader is on: the Mac
// app says so (macos/Sources/AppDelegate.swift), and without one no page is read for it.
import { $ } from './ui-common.js';
import { plain } from './text.js';

/** A page's words as paragraphs: a wider gap between two lines parts them. */
export function paragraphs(t) {
  const out = [];
  const gaps = [];
  for (let i = 1; i < t.lines.length; i++) gaps.push(Math.abs(t.lines[i].base - t.lines[i - 1].base));
  const usual = gaps.length ? [...gaps].sort((a, b) => a - b)[gaps.length >> 1] : 0;
  let a = 0;
  t.lines.forEach((l, i) => {
    if (!i || !(gaps[i - 1] > usual * 1.35)) return;
    out.push(plain(t.str.slice(a, l.a)));
    a = l.a;
  });
  out.push(plain(t.str.slice(a)));
  return out.filter(Boolean);
}

export class VoiceUI {
  /** A screen reader is on, or not any more. */
  voice(on) {
    on = !!on;
    if (on === !!this.hears) return;
    this.hears = on;
    if (!on) {
      clearTimeout(this.voiceT);
      $('voice').remove();
      $('stage').removeAttribute('role');
      $('stage').setAttribute('aria-label', 'Bookshelf');
      return;
    }
    const box = document.createElement('div');
    box.id = 'voice';
    box.innerHTML = '<p id="voice-say" role="status"></p><section id="voice-pages" aria-label="The open pages" hidden></section>';
    $('stage').after(box);
    $('stage').setAttribute('role', 'img');
    this.voicePages();
  }

  voiceSay(what) {
    if (this.hears) $('voice-say').textContent = what;
  }

  /** Other pages lie open, or none. */
  voicePages() {
    if (!this.hears) return;
    clearTimeout(this.voiceT);
    const r = this.app.reader;
    const box = $('voice-pages');
    if (!this.reading || !r.meta) {
      box.hidden = true;
      box.replaceChildren();
      this.voiceAt = '';
      $('stage').setAttribute('aria-label', 'Bookshelf');
      return;
    }
    const pages = r.openPages();
    const where = `Page ${pages.map((n) => r.pageName(n)).join(' and ')}`;
    $('stage').setAttribute('aria-label', `${r.meta.title}, open. ${where}`);
    const at = `${r.meta.id} ${pages} ${where}`;
    if (at === this.voiceAt) return;
    this.voiceAt = at;
    this.voiceSay(where);
    // (once you stay: leafing through, no page is read)
    this.voiceT = setTimeout(() => this.voiceWords(at, pages), 250);
  }

  voiceWords(at, pages) {
    const r = this.app.reader;
    if (!this.hears || this.voiceAt !== at || !r.text) return;
    if (!r.text.doc) return void (this.voiceT = setTimeout(() => this.voiceWords(at, pages), 400));
    const box = $('voice-pages');
    box.hidden = false;
    box.replaceChildren(
      ...pages.map((n) => {
        const page = document.createElement('article');
        page.setAttribute('aria-label', `Page ${r.pageName(n)}`);
        const write = (t) => {
          const all = paragraphs(t);
          page.replaceChildren(
            ...(all.length ? all : ['No words on this page.']).map((words) => {
              const p = document.createElement('p');
              p.textContent = words;
              return p;
            }),
          );
        };
        const t = r.text.words(n, write);
        if (t) write(t);
        return page;
      }),
    );
  }

  /** The shelf has come to rest at another book. */
  voiceBook(meta) {
    if (!this.hears || this.reading) return;
    clearTimeout(this.voiceT);
    this.voiceT = setTimeout(() => !this.reading && this.voiceSay([meta.title, meta.author].filter(Boolean).join(', ')), 350);
  }
}
