import assert from 'node:assert/strict';
import test from 'node:test';
import { coerceParsedResume } from '../../../packages/shared/index.ts';
import { applicationBody, redditFirst, shortHeadline, dropRepeatedOpening, keyProjects, linkProjects, missingProjects, letterBody, openingLine, autoApplyBlocker, completeKit, emailInPost, mailComposeUrl, openTodos, pickByQuota, parseAnalysis, readAutopilot, redditComposeUrl, repeatedSentence, tailorResume } from '../src/lib/kit.ts';

const resume = coerceParsedResume({
  full_name: 'Jane Sample', email: 'jane@example.com', headline: 'Web developer',
  resume: { summary: 'Developer with 3 years of experience.', work: [{ company: 'Acme', title: 'Developer', start_date: '2022', bullets: ['Cut load time by 40%', 'Built a React app'] }], skills: [{ category: 'Web', items: ['React', 'Node.js'] }], projects: [{ name: 'A' }, { name: 'B' }] },
});
const post = { title: '[Hiring] React dev', body: 'Email an intro and resume to jobs@studio.io', url: 'https://www.reddit.com/r/x/comments/1/a/', author: 'studio_hr', source: 'reddit' };
const analysis = (extra = {}) => ({ hiring: true, title: 'React dev', tldr: 't', fit_reason: 'f', fit_score: 90, gaps: [], red_flags: [], apply_method: 'email', apply_email: 'jobs@studio.io', apply_instructions: '', remote_type: 'remote', employment_type: 'unknown', requirements: [{ type: 'intro', label: 'Intro', detail: '' }, { type: 'resume', label: 'Resume', detail: '' }], ...extra });
const written = (extra = {}) => ({ subject: 'React dev', message: 'Hello, I am Jane.', headline: 'React developer', summary: 'Developer with 3 years of experience.', work: [], project_order: [], skills: [], answers: [], ...extra });
const on = { enabled: true, minFit: 75, dailyCap: 3 };
const job = { title: 'React dev', company: 'Studio', channel: 'r/forhire', direct: false };
const build = (a, w, p = post) => completeKit(written(w), parseAnalysis(analysis(a), p).kit, resume, job);

test('recipient must really be in the post', () => {
  assert.equal(emailInPost('jobs@studio.io', post.body), 'jobs@studio.io');
  assert.equal(emailInPost('jobs@studio.io', 'write to jobs [at] studio [dot] io'), 'jobs@studio.io');
  assert.equal(emailInPost('jobs@studio.io', 'write to jobs at studio dot io please'), 'jobs@studio.io');
  assert.equal(emailInPost('jobs@studio.io', 'write to jobs@studio.io.'), 'jobs@studio.io');
  assert.equal(emailInPost('evil@other.io', post.body), '');
  assert.equal(emailInPost('jobs@studio.io', 'write to otherjobs@studio.io'), '');
  assert.equal(parseAnalysis(analysis({ apply_email: 'evil@other.io' }), post).kit.apply.method, 'unknown');
});

test('auto-apply runs only when nothing is left for the user', () => {
  assert.equal(autoApplyBlocker(build(), on), null);
  assert.match(autoApplyBlocker(build(), { ...on, enabled: false }), /off/);
  assert.match(autoApplyBlocker(build({ fit_score: 60 }), on), /below/);
  assert.match(autoApplyBlocker(build({ red_flags: ['Upfront fee'] }), on), /red flag/i);
  assert.match(autoApplyBlocker(build({ apply_method: 'reddit_dm' }), on), /email/);
  assert.match(autoApplyBlocker(build({}, { message: 'My rate is [your rate].' }), on), /blank/);
  assert.match(autoApplyBlocker(parseAnalysis(analysis(), post).kit, on), /prepared/);
  const video = build({ requirements: [{ type: 'video_intro', label: 'Video', detail: '' }] }, { answers: [{ index: 2, content: 'Hi, I am Jane.', needs_user: false }] });
  assert.match(autoApplyBlocker(video, on), /Video/);
});

test('a video intro gets a speech and stays a TODO until done', () => {
  const kit = build({ requirements: [{ type: 'video_intro', label: 'Video', detail: '' }] }, { answers: [{ index: 2, content: 'Hi, I am Jane.', needs_user: false }] });
  assert.deepEqual(kit.requirements.map(r => r.type), ['intro', 'resume', 'video_intro']);
  assert.equal(openTodos(kit)[0].content, 'Hi, I am Jane.');
  assert.doesNotMatch(applicationBody(kit), /Hi, I am Jane/); // the speech itself is never sent
  kit.requirements[2].done = true;
  assert.match(autoApplyBlocker(kit, on), /Video/); // done, but there is no link to send yet
  kit.requirements[2].link = 'https://youtu.be/abc';
  assert.equal(autoApplyBlocker(kit, on), null);
  assert.match(applicationBody(kit), /youtu\.be\/abc/);
  assert.equal(openTodos(kit).length, 0);
});

test('tailoring cannot add numbers, skills or employers', () => {
  const out = tailorResume(written({ summary: 'Developer with 9 years of experience.', work: [{ index: 0, bullets: ['Built a React app', 'Cut load time by 80%'] }, { index: 5, bullets: ['Ran Google'] }], skills: [{ category: 'Top', items: ['react', 'Kubernetes'] }], project_order: [1, 1, 7] }), resume);
  assert.equal(out.resume.summary, 'Developer with 3 years of experience.');
  assert.deepEqual(out.resume.work, resume.resume.work);
  assert.deepEqual(out.resume.skills, [{ category: 'Top', items: ['React'] }, { category: 'Web', items: ['Node.js'] }]);
  assert.deepEqual(out.resume.projects.map(p => p.name), ['B', 'A']);
  const reordered = tailorResume(written({ work: [{ index: 0, bullets: ['Built a React app', 'Cut load time by 40%'] }] }), resume);
  assert.equal(reordered.resume.work[0].bullets[0], 'Built a React app');
  assert.equal(reordered.resume.work[0].company, 'Acme');
});

test('texts with facts that are not on the resume wait for review', () => {
  assert.match(autoApplyBlocker(build({}, { message: 'I have 8 years of Kubernetes.' }), on), /number 8/);
  assert.match(autoApplyBlocker(build({}, { message: 'See https://evil.test/x.' }), on), /evil\.test/);
  assert.equal(build({}, { message: 'I cut load time by 40%.' }).review, '');
  assert.equal(build({ apply_instructions: 'Follow the subject format' }, { subject: '[Hiring] React dev' }).subject, 'React dev');
});

test('auto-apply settings default to off and are clamped', () => {
  assert.equal(readAutopilot(undefined).enabled, false);
  assert.equal(readAutopilot({ autopilot: { enabled: 'yes' } }).enabled, false);
  assert.deepEqual(readAutopilot({ autopilot: { enabled: true, minFit: 1, dailyCap: 999 } }), { enabled: true, minFit: 50, dailyCap: 10 });
});

test('Reddit link is filled in and extra answers are included', () => {
  const kit = build({ apply_method: 'reddit_dm', requirements: [{ type: 'rate', label: 'Hourly rate', detail: '' }] }, { answers: [{ index: 2, content: '$20/hour', needs_user: false }] });
  const url = new URL(redditComposeUrl(kit));
  assert.equal(url.searchParams.get('to'), 'studio_hr');
  assert.match(url.searchParams.get('message'), /Hourly rate:\n\$20\/hour/);
  assert.match(url.searchParams.get('message'), /RESUME\nJane Sample/);
});

test('digest takes 7 direct and 3 website jobs, topping up when one kind is short', () => {
  const make = (d, w) => [...Array(w).fill('w'), ...Array(d).fill('d')].map((kind, i) => ({ kind, i }));
  const count = (d, w) => { const p = pickByQuota(make(d, w), x => x.kind === 'd', 10); return [p.filter(x => x.kind === 'd').length, p.filter(x => x.kind === 'w').length]; };
  assert.deepEqual(count(20, 20), [7, 3]);
  assert.deepEqual(count(2, 20), [2, 8]);
  assert.deepEqual(count(20, 0), [10, 0]);
  assert.deepEqual(count(1, 1), [1, 1]);
});
test('the email link opens the right mailbox with everything filled in', () => {
  const url = new URL(mailComposeUrl(build(), 'me@gmail.com', 'https://app.test/r/1/x'));
  assert.equal(url.host, 'mail.google.com');
  assert.deepEqual(['authuser', 'to', 'su'].map(k => url.searchParams.get(k)), ['me@gmail.com', 'jobs@studio.io', 'Application for React dev - Jane Sample']);
  assert.match(url.searchParams.get('body'), /^Hi Studio team,[\s\S]*I am Jane\.[\s\S]*https:\/\/app\.test\/r\/1\/x$/);
  assert.match(mailComposeUrl(build(), 'me@work.com', ''), /^mailto:/);
  assert.equal(mailComposeUrl(build({ apply_method: 'link' }), 'me@gmail.com', ''), '');
});

test('every application says who, which job and where in its first line', () => {
  assert.equal(build().message, 'Hi Studio team,\n\nMy name is Jane Sample, and I am writing to apply for the React dev role at Studio. I saw your post in r/forhire.\n\nI am Jane.\n\nBest regards,\nJane Sample');
  assert.match(build({}, { contact_name: 'Mara' }).message, /^Hi Mara,\n\nMy name is Jane Sample, and I am writing to apply/);
  assert.equal(openingLine({ title: 'Design Internship', company: 'Unknown', channel: '', direct: true }, ''), 'I am writing to apply for the Design Internship.');
  assert.match(openingLine({ title: 'Engineer', company: 'Osean Labs K.K.', channel: 'r/x', direct: false }, 'Jane'), /at Osean Labs K\.K\. I saw/);
  assert.equal(build().subject, 'Application for React dev - Jane Sample');
  assert.equal(build({ apply_instructions: 'Use the subject "Clinic dev"' }, { subject: 'Clinic dev' }).subject, 'Clinic dev');
});
test('a greeting, opening or sign-off from the model is not doubled', () => {
  assert.equal(letterBody("Hi team,\n\nI'm applying for the React role. I built things.\n\nThanks,\nJane Sample", 'Jane Sample'), 'I built things.');
  assert.equal(letterBody('I built an application for clinics.', 'Jane Sample'), 'I built an application for clinics.');
});

test('a sentence reused from another application is noticed', () => {
  const line = 'I built a shift planner for a student cafe and rebuilt it after the first version failed.';
  assert.ok(repeatedSentence(`Hi Ann,\n\n${line} Talk soon?`, [`Hi Bob,\n\nHello there. ${line}`]));
  assert.equal(repeatedSentence(`Hi Ann,\n\n${line}`, ['Hi Bob,\n\nSomething else entirely.']), '');
});

test('the project that makes the job a match leads the email and the resume', () => {
  const projects = [{ name: 'Chronicles: Online RPG', url: 'https://rpg.test/' }, { name: 'PharmaAI', url: '' }, { name: 'Swift-Prep', url: 'https://swift-prep.test/' }];
  const cv = { ...resume, resume: { ...resume.resume, projects } };
  const kit = parseAnalysis(analysis({ fit_reason: "Your work on 'Swift Prep' matches their education product." }), post).kit;
  assert.deepEqual(keyProjects(kit, cv), [2]);
  const make = message => completeKit(written({ message, project_order: [0, 1, 2] }), kit, cv, job);
  const good = make('I like your product.\n\nI built Swift-Prep, which makes quizzes.');
  assert.match(good.message, /I built Swift-Prep \(https:\/\/swift-prep\.test\/\), which/);
  assert.equal(good.review, '');
  assert.equal(good.resume.resume.projects[0].name, 'Swift-Prep');
  assert.match(make('I built a game.').review, /does not mention Swift-Prep/);
  assert.deepEqual(missingProjects('I built a game.', kit, cv), ['Swift-Prep']);
});
test('links are added once and never inside a word or possessive', () => {
  const cv = { resume: { projects: [{ name: 'Zenith', url: 'https://z.test/' }] } };
  assert.equal(linkProjects('Zenith is mine. Zenith works.', cv), 'Zenith (https://z.test/) is mine. Zenith works.');
  for (const t of ['See Zenith (https://z.test).', "Zenith's users like it.", 'Zenithal things.']) assert.equal(linkProjects(t, cv), t);
});

test('an opening line copied by the model is removed', () => {
  const opening = openingLine({ title: 'Dev', company: 'X', channel: 'Hacker News', direct: false }, 'Jane');
  assert.equal(dropRepeatedOpening('I saw your post in the "Who is hiring?" thread on Hacker News. I build apps.\n\nMore.', opening), 'I build apps.\n\nMore.');
  assert.equal(dropRepeatedOpening(`${opening}\n\nI build apps.`, opening), 'I build apps.');
});

test('rewording cannot lose figures or shrink a text, and headlines stay short', () => {
  const cv = { ...resume, resume: { ...resume.resume, projects: [{ name: 'A', description: 'Makes quizzes for 300 students in 5 schools every week.' }] } };
  const tailor = description => tailorResume(written({ projects: [{ index: 0, description }] }), cv).resume.projects[0].description;
  assert.equal(tailor('Every week it makes quizzes for 300 students in 5 schools.'), 'Every week it makes quizzes for 300 students in 5 schools.');
  assert.match(tailor('Makes quizzes for students in many schools, every single week.'), /300/);
  assert.match(tailor('300 students, 5 schools.'), /^Makes quizzes/);
  assert.equal(shortHeadline('AI Engineer | Full-Stack', 'Developer'), 'Developer');
  assert.equal(shortHeadline('React and Node.js Developer', 'Developer'), 'React and Node.js Developer');
});

test('Reddit jobs get up to three places in front', () => assert.deepEqual(redditFirst(['h1', 'r1', 'h2', 'r2', 'r3', 'r4'], x => x[0] === 'r'), ['r1', 'r2', 'r3', 'h1', 'h2', 'r4']));
