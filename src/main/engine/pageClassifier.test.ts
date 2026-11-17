import { describe, expect, it } from 'vitest';
import type { CategoryKey } from '../../shared/model';
import { classifyPage, isContentClassifiable, makeCreatorKey, searchQuery, type PageSignals } from './pageClassifier';

const YT = 'youtube.com';
const page = (p: Partial<PageSignals>): PageSignals => ({
  url: 'https://www.youtube.com/watch?v=abc', title: '', description: '', keywords: '', headings: '', channel: null, genre: null, ...p,
});
const none = new Map<string, CategoryKey>();

describe('which pages get classified', () => {
  it('only mixed-content sites the user has not classified themselves', () => {
    expect(isContentClassifiable('video', false)).toBe(true);
    expect(isContentClassifiable('social', false)).toBe(true);
    expect(isContentClassifiable('other', false)).toBe(true);
    expect(isContentClassifiable('education', false)).toBe(false);
    expect(isContentClassifiable('adult', false)).toBe(false);
    expect(isContentClassifiable('video', true)).toBe(false);
  });
});

describe('classifyPage', () => {
  it('recognises a Physics Wallah lecture from its title and channel', () => {
    const v = classifyPage(page({ title: 'Kinematics One Shot | Class 11 Physics | JEE Mains 2027 - YouTube', channel: 'Physics Wallah' }), YT, none);
    expect(v?.category).toBe('education');
    expect(v?.creatorKey).toBe('youtube.com|physicswallah');
    expect(makeCreatorKey(YT, '@PhysicsWallah')).toBe(v?.creatorKey);
  });

  it('recognises entertainment', () => {
    expect(classifyPage(page({ title: 'Funny Prank on my Brother 😂 | Daily Vlog' }), YT, none)?.category).toBe('entertainment');
  });

  it('recognises programming content', () => {
    expect(classifyPage(page({ title: 'Python Full Course for Beginners | Programming Tutorial' }), YT, none)?.category).toBe('development');
  });

  it('handles words at the end of a sentence', () => {
    const v = classifyPage(page({ title: 'Full lecture on thermodynamics.', description: 'Derivation of the first law, explained for JEE.' }), YT, none);
    expect(v?.category).toBe('education');
  });

  it('stays out of it when the page gives too little to go on', () => {
    expect(classifyPage(page({ title: 'My day' }), YT, none)).toBeNull();
    expect(classifyPage(page({ title: 'Watch this' }), YT, none)).toBeNull();
  });

  it('does not decide on a mixed page', () => {
    // As much entertainment as education: not confident either way.
    expect(classifyPage(page({ title: 'Physics vlog' }), YT, none)).toBeNull();
    // Mostly entertainment with a passing mention of a subject is entertainment.
    expect(classifyPage(page({ title: 'Funny physics prank vlog' }), YT, none)?.category).toBe('entertainment');
  });

  it("uses the platform's own category label", () => {
    const v = classifyPage(page({ title: 'Episode 4', genre: 'Education' }), YT, none);
    expect(v?.category).toBe('education');
    expect(v?.reason).toBe('YouTube category: Education');
  });

  it('lets clear page text overrule a generic platform label', () => {
    const v = classifyPage(page({ title: 'Class 12 Chemistry One Shot | NCERT Organic Chemistry Lecture', genre: 'People & Blogs' }), YT, none);
    expect(v?.category).toBe('education');
  });

  it("puts the user's own rule for a channel above everything", () => {
    const learned = new Map<string, CategoryKey>([[makeCreatorKey(YT, 'Some Creator')!, 'education']]);
    const v = classifyPage(page({ title: 'Funny prank vlog', channel: 'Some  Creator ', genre: 'Comedy' }), YT, learned);
    expect(v).toMatchObject({ category: 'education', confidence: 1 });
  });

  it('uses the search query on results pages', () => {
    expect(searchQuery('https://www.youtube.com/results?search_query=jee+physics+lecture')).toBe('jee physics lecture');
    const v = classifyPage(page({ url: 'https://www.youtube.com/results?search_query=jee+physics+one+shot+lecture', title: 'YouTube' }), YT, none);
    expect(v?.category).toBe('education');
  });

  it('never produces a safety category', () => {
    const v = classifyPage(page({ title: 'something', genre: 'Adult' }), YT, none);
    expect(v === null || !['adult', 'gambling', 'dating', 'drugs', 'violence'].includes(v.category)).toBe(true);
  });
});
