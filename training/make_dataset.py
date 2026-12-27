"""Synthetic training data for Relay's screenshot-to-tasks model.

Every example is generated from templates with made-up people, companies and tasks; no real screenshots,
messages or user data are used. Each example pairs text as a phone's text recognition would return it
(wrapped lines, interface labels, links, occasional recognition errors) with the answer the model should
write:

    KIND: list | requests | save | none
    TASK: <clean imperative title> | <due phrase copied from the text, or ->
    TITLE: <title for a post or article to save>

Due phrases are copied, not converted: Relay turns them into dates with its own tested code, so the model
never does date arithmetic. Vocabulary is split so the test set uses verbs, objects and names the model
never saw in training.

Usage: python make_dataset.py OUT_DIR [--train 6000] [--val 400] [--test 600] [--seed 7]
"""
import argparse, json, random, re
from pathlib import Path

VERBS = {
    'send': ['the signed contract', 'the launch notes', 'the invoice to finance', 'the slides to the team', 'the weekly update', 'feedback on the draft', 'the onboarding checklist'],
    'review': ['the pricing page copy', 'the pull request', 'the Q1 budget', 'the vendor proposal', 'the hiring plan', 'the release notes'],
    'book': ['a room for the kickoff', 'flights to Denver', 'the venue for the offsite', 'a table for Friday dinner', 'a dentist appointment'],
    'draft': ['the onboarding email', 'the press release', 'a reply to the client', 'the board memo', 'the job description'],
    'update': ['the roadmap deck', 'the project timeline', 'the support docs', 'the team wiki', 'the sales forecast'],
    'fix': ['the login bug', 'the broken checkout link', 'the flaky test', 'the typo on the homepage', 'the export timeout'],
    'schedule': ['the design review', 'a call with the vendor', 'the quarterly planning session', 'one-on-ones for next week'],
    'call': ['the plumber', 'the insurance company', 'the landlord', 'the bank about the card'],
    'pay': ['the electricity bill', 'the parking ticket', 'the contractor invoice', 'rent'],
    'prepare': ['the demo for the client', 'the agenda for Monday', 'the expense report', 'the training materials'],
    'confirm': ['the delivery date', 'the catering order', 'the speaker lineup', 'the hotel booking'],
    'share': ['the meeting recording', 'the survey results', 'the final designs', 'the access link'],
    'order': ['new laptop chargers', 'office supplies', 'the team t-shirts', 'printer ink'],
    'finalize': ['the budget before the holidays', 'the vendor contract', 'the event plan', 'the launch checklist'],
    'renew': ['the domain', 'the passport', 'the gym membership', 'the software licenses'],
    'submit': ['the grant application', 'the timesheet', 'the tax forms', 'the conference talk'],
    'pick up': ['the dry cleaning', 'the package from the post office', 'groceries', 'the kids at 4'],
    'cancel': ['the unused subscription', 'the duplicate order', 'the old phone plan'],
    'test': ['the new signup flow', 'the backup restore', 'the mobile build'],
    'write': ['the blog post', 'thank-you notes', 'the test plan', 'the quarterly report'],
    'organize': ['the shared drive', 'the team offsite', 'the garage'],
    'migrate': ['the database to the new cluster', 'the old tickets', 'email to the new domain'],
    'clean': ['the kitchen', 'up the backlog', 'the old branches'],
    'return': ['the library books', 'the rental car', 'the borrowed projector'],
    'reply': ['to the recruiter', 'to the customer complaint', 'to the partner email'],
    'buy': ['milk and eggs', 'a birthday gift for Sam', 'new running shoes', 'a phone case'],
    'approve': ['the design mockups', 'the time off request', 'the purchase order'],
    'archive': ['the finished projects', 'last year\'s invoices', 'old chat channels'],
    'invite': ['the new hires to standup', 'guests to the launch party', 'the vendor to the review'],
    'plan': ['the product launch', 'the team dinner', 'next sprint', 'the holiday schedule'],
}
SHORT_ERRANDS = ['Milk', 'Eggs', 'Bread', 'Coffee beans', 'Dish soap', 'Bananas', 'Batteries', 'Light bulbs', 'Dog food', 'Paper towels', 'Olive oil', 'Rice', 'Tomatoes', 'Yogurt', 'Shampoo', 'Trash bags']
NAMES = ['Sam', 'Alex', 'Priya', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Jamie', 'Avery', 'Quinn', 'Rowan', 'Devi', 'Mateo', 'Lena', 'Omar', 'Noor', 'Kai', 'Ines', 'Theo', 'Maya', 'Ezra', 'Zoe', 'Felix']
SURNAMES = ['Sample', 'Example', 'Rivera', 'Okafor', 'Lindqvist', 'Moreau', 'Tanaka', 'Haddad', 'Novak', 'Brennan', 'Castillo', 'Iyer', 'Kowalski', 'Mensah']
COMPANIES = ['Example Labs', 'Northwind', 'Acme Studio', 'Bluefin Data', 'Orbit Health', 'Juniper Works', 'Lattice Co', 'Harbor Analytics', 'Pinecone Supply', 'Sunset Clinics']
DUES = ['today', 'tomorrow', 'tonight', 'by Fri', 'by Friday', 'next Monday', 'on Tuesday', 'by Jan 5', 'due Jan 12', 'by 12/30', 'on 1/15', 'before Friday', 'by March 3', 'by Mar 31st', 'Monday', 'by Thursday', 'EOD']
HEADINGS = ['To do', 'Today', 'This week', 'Launch checklist', 'Sprint', 'Errands', 'Groceries', 'Home', 'Work', 'Next steps', 'Priorities', 'Weekend']
CHROME = {
    'status': ['9:41', '12:16', '8:10', '11:40 AM', '5G', '100%'],
    'social': ['Like  Comment  Repost  Send', '408  61  55', '728  77  13', 'Post your reply', '+ Follow', 'Show more', 'Translate post', '2,413 Views', 'Reply  Retweet  Like'],
    'mail': ['Reply  Forward', 'Reply all', 'Inbox', 'Archive  Delete', 'Sent from my phone'],
    'chat': ['Message #general', 'Type a message', 'Delivered', 'Read 10:02'],
}
STATEMENTS = [
    'Thanks for the call today.', 'The team enjoyed the demo and the feedback was positive.', 'Hope you had a great weekend.',
    'We shipped the beta to the first ten customers.', 'Numbers look strong this quarter.', 'The venue has parking on site.',
    'Let me know if anything is unclear.', 'I talked to legal this morning.', 'The client loved the new direction.',
    'Traffic was up 20% last week.', 'It was great meeting everyone at the summit.', 'The build is green again.',
]
POST_OPENERS = [
    "It's hard to overstate how fast small teams are changing.", 'Planning used to be something you did once a quarter.',
    'Most teams do not have a tooling problem, they have a clarity problem.', 'Here is what I learned shipping our first product.',
    'Hiring is the hardest part of building a company.', 'Agents are changing how work gets organized.',
    'We grew from 3 to 40 people in a year and almost broke everything.', 'Nobody talks about how lonely early-stage building is.',
]
POST_BODY = [
    'By writing things down and sharing them, a team can remember far more than any one person.',
    'That was useful, but also slow, and not nearly as accessible as we would like.',
    'When you hear about agent teams, it is not science fiction anymore.',
    'The best managers I know spend most of their time removing obstacles.',
    'If you have ever worked in a large organization, you know how dramatic it can get.',
    'I look to the next year with optimism and a little bit of fear.',
    'Small habits compound faster than big plans.',
    'Every process starts as a fix and ends as a burden.',
]
FACT_TEMPLATES = [
    '{n} regional suppliers worth {m} billion dollars went to small businesses over the last 90 days',
    '{n} licensed clinics across the region listed in one public file',
    '{n} active permits in Example County, with {k} permits expiring by Mar 31st, 2027',
    '{n} home improvement contractors renewing licenses this spring',
    '{n} new restaurant registrations in the last quarter',
    '{n} open public tenders closing in January',
]
ARTICLE_HEADLINES = [
    'How small teams plan with shared calendars', 'The quiet return of the paper notebook', 'Why weekly reviews beat daily standups',
    'A field guide to running better meetings', 'What we got wrong about remote onboarding', 'Five lessons from a year of async work',
]


def split_vocab(rng):
    verbs = sorted(VERBS)
    rng.shuffle(verbs)
    cut = int(len(verbs) * 0.8)
    names = NAMES[:]
    rng.shuffle(names)
    return {'train': (verbs[:cut], names[:18], COMPANIES[:7], SHORT_ERRANDS[:12]), 'test': (verbs[cut:], names[18:], COMPANIES[7:], SHORT_ERRANDS[12:])}


class Gen:
    def __init__(self, rng, vocab):
        self.r = rng
        self.verbs, self.names, self.companies, self.errand_words = vocab

    def task(self):
        # No repeats within one screenshot.
        for _ in range(50):
            verb = self.r.choice(self.verbs)
            obj = self.r.choice(VERBS[verb])
            if (verb, obj) not in self.used:
                break
        self.used.add((verb, obj))
        return verb, obj

    def person(self):
        return f'{self.r.choice(self.names)} {self.r.choice(SURNAMES)}'

    def wrap(self, text, width=None):
        width = width or self.r.randint(32, 58)
        words, lines, line = text.split(), [], ''
        for w in words:
            if line and len(line) + 1 + len(w) > width:
                lines.append(line)
                line = w
            else:
                line = (line + ' ' + w).strip()
        if line:
            lines.append(line)
        return lines

    def ocr_noise(self, line):
        """Rare recognition errors, applied to source text only (answers stay clean)."""
        r = self.r
        if r.random() < 0.06:
            line = re.sub(r'\bl', '1', line, count=1)
        if r.random() < 0.05:
            line = line.replace('rn', 'm', 1)
        if r.random() < 0.05:
            line = line.replace(',', '.', 1)
        if r.random() < 0.04:
            line = line.replace('e', 'c', 1)
        return line

    def chrome(self, *kinds):
        return [self.r.choice(CHROME[k]) for k in kinds if self.r.random() < 0.6]

    # ---- example kinds ----
    def checklist(self):
        r = self.r
        marker = r.choice(['- ', '• ', '* ', '[ ] ', '☐ ', 'NUM', 'o ', '© ', ''])
        items, answer = [], []
        for i in range(r.randint(2, 7)):
            verb, obj = self.task()
            title = f'{verb.capitalize()} {obj}'
            due = r.choice(DUES) if r.random() < 0.4 else None
            done = r.random() < 0.15
            text = title if not due else (f'{title} {due}' if r.random() < 0.7 else f'{title}, {due}')
            items.append((text, done))
            if not done:
                answer.append((title, due))
        lines = []
        if r.random() < 0.6:
            lines.append(r.choice(HEADINGS))
        for i, (text, done) in enumerate(items):
            m = f'{i + 1}. ' if marker == 'NUM' else marker
            if done:
                m = r.choice(['[x] ', '☑ ', '✓ ', '- [x] '])
            wrapped = self.wrap(m + text, r.choice([60, 60, 40, 32]))
            lines.extend(wrapped)
        lines = self.chrome('status') + lines
        if not answer:
            return None
        return '\n'.join(self.ocr_noise(l) for l in lines), 'list', answer

    def errands(self):
        r = self.r
        picks = r.sample(self.errand_words, r.randint(3, 4))
        lines = [r.choice(['Groceries', 'Shopping', 'Errands', 'Store'])] if r.random() < 0.7 else []
        lines += picks
        answer = [(p, None) for p in picks]
        if r.random() < 0.5:
            verb, obj = self.task()
            lines.append(f'{verb.capitalize()} {obj}')
            answer.append((f'{verb.capitalize()} {obj}', None))
        return '\n'.join(lines), 'list', answer

    def request_sentence(self):
        r = self.r
        verb, obj = self.task()
        due = r.choice(DUES) if r.random() < 0.5 else None
        core = f'{verb} {obj}' + (f' {due}' if due else '')
        form = r.choice(['Please {c}.', 'Can you {c}?', 'Could you {c}?', 'We need to {c}.', 'I need to {c}.', "Don't forget to {c}.", 'Remember to {c}.', "Let's {c}.", '{C}.', 'Can you also {c}?', 'Would you mind if you {c}?'])
        if form == 'Would you mind if you {c}?':
            form = 'Could you {c} when you get a chance?'
        sentence = form.replace('{c}', core).replace('{C}', core[0].upper() + core[1:])
        return sentence, (f'{verb.capitalize()} {obj}', due)

    def email(self):
        r = self.r
        sender, to = self.person(), r.choice(self.names)
        header = [f'From: {sender}', f'To: {to}', f'Subject: {r.choice(["Re: Kickoff plan", "Next steps", "Quick favor", "Follow-up", "Launch prep", "This week"])}'] if r.random() < 0.6 else []
        sentences, answer = [], []
        for _ in range(r.randint(1, 3)):
            s, a = self.request_sentence()
            sentences.append(s)
            answer.append(a)
        for _ in range(r.randint(1, 3)):
            sentences.insert(r.randint(0, len(sentences)), r.choice(STATEMENTS))
        body = []
        for para in [' '.join(sentences)]:
            body += self.wrap(para)
        lines = self.chrome('status') + header + ['', f'Hi {to},', ''] + body + ['', r.choice(['Thanks,', 'Best,', 'Cheers,', 'Regards,']), sender.split()[0]] + self.chrome('mail')
        return '\n'.join(self.ocr_noise(l) for l in lines), 'requests', answer

    def chat(self):
        r = self.r
        lines, answer = self.chrome('status'), []
        for _ in range(r.randint(3, 6)):
            name = r.choice(self.names)
            time = f'{r.randint(1, 12)}:{r.randint(0, 59):02d} {r.choice(["AM", "PM"])}'
            if r.random() < 0.45:
                s, a = self.request_sentence()
                answer.append(a)
            else:
                s = r.choice(STATEMENTS + ['lol', 'sounds good', 'on it', 'thanks!', 'nice work 🎉', 'ok will do'])
            lines += [f'{name}  {time}'] + self.wrap(s, r.randint(28, 40))
        lines += self.chrome('chat')
        if not answer:
            return None
        return '\n'.join(self.ocr_noise(l) for l in lines), 'requests', answer

    def post(self):
        r = self.r
        author = self.person()
        x_style = r.random() < 0.5
        head = [f'{r.choice(self.names)} {r.choice(SURNAMES)} likes this', ''] if (not x_style and r.random() < 0.5) else []
        if x_style:
            handle = '@' + author.lower().replace(' ', '')
            head += ['Post', '', author, handle, '']
        else:
            head += [f'{author}  in  · {r.choice(["1st", "2nd", "3rd+"])}', f'{r.choice(["Founder", "CEO", "Head of Product", "Engineer"])} at {r.choice(self.companies)}', f'{r.randint(1, 6)}{r.choice("hdw")} ·', '']
        opener = r.choice(POST_OPENERS)
        paras = [opener] + r.sample(POST_BODY, r.randint(2, 4))
        body = []
        for p in paras:
            body += self.wrap(p) + ['']
        lines = self.chrome('status') + head + body + self.chrome('social', 'social')
        title = f"Read {author}'s post: {opener.rstrip('.')}"
        return '\n'.join(self.ocr_noise(l) for l in lines), 'save', title

    def thread(self):
        r = self.r
        author = r.choice(self.companies)
        handle = '@' + author.lower().replace(' ', '')
        intro = f'{r.choice(["Dec 26th, 2026: ", "Jan 3rd, 2027: ", ""])}If you sell anything B2B, we posted {r.randint(3, 6)} free lists today with {r.randint(10, 400):,},{r.randint(100, 999)} records.'
        lines = self.chrome('status') + ['Post', '', author, handle, ''] + self.wrap(intro) + ['', 'Bookmark this. Each one has the file and the sample emails.', '']
        for i, t in enumerate(r.sample(FACT_TEMPLATES, r.randint(3, 5))):
            fact = t.format(n=f'{r.randint(1, 40)},{r.randint(100, 999)}', m=f'{r.randint(1, 9)}.{r.randint(10, 99)}', k=f'{r.randint(1, 9)},{r.randint(100, 999)}')
            lines += self.wrap(f'{i + 1}. {fact}') + [f'{handle[1:]}.com/{handle[1:]}/sta...', '']
        lines += self.chrome('social')
        title = f"Read {author}'s post: " + re.sub(r'^[A-Z][a-z]{2} \d+\w\w, \d{4}: ', '', intro).split(' with ')[0]
        return '\n'.join(self.ocr_noise(l) for l in lines), 'save', title

    def article(self):
        r = self.r
        headline = r.choice(ARTICLE_HEADLINES)
        lines = self.chrome('status') + [headline, f'By {self.person()} · {r.randint(3, 12)} min read', '']
        for p in r.sample(POST_BODY, 3):
            lines += self.wrap(p, r.randint(40, 60)) + ['']
        return '\n'.join(self.ocr_noise(l) for l in lines), 'save', f'Read: {headline}'

    def nothing(self):
        r = self.r
        lines = self.chrome('status', 'status') + r.sample(['Settings', 'Wi-Fi', 'Bluetooth', 'Battery 82%', 'Total $42.18', 'Visa ••••', 'Order #48213', 'Delivered', '3 items', 'Search', 'Home'], 5)
        return '\n'.join(lines), 'none', None

    def make(self):
        kinds = [self.checklist] * 5 + [self.errands] * 2 + [self.email] * 4 + [self.chat] * 3 + [self.post] * 3 + [self.thread] * 2 + [self.article] + [self.nothing]
        while True:
            self.used = set()
            out = self.r.choice(kinds)()
            if out:
                return out


def answer_text(kind, answer):
    if kind == 'save':
        return f'KIND: save\nTITLE: {answer}'
    if kind == 'none':
        return 'KIND: none'
    return f'KIND: {kind}\n' + '\n'.join(f'TASK: {t} | {d or "-"}' for t, d in answer)


def prompt_text(source):
    return f'Turn this screenshot text into tasks.\n<text>\n{source}\n</text>'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--train', type=int, default=6000)
    ap.add_argument('--val', type=int, default=400)
    ap.add_argument('--test', type=int, default=600)
    ap.add_argument('--seed', type=int, default=7)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    vocab = split_vocab(rng)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for split, n, v in [('train', a.train, 'train'), ('val', a.val, 'train'), ('test', a.test, 'test')]:
        gen = Gen(random.Random(f'{a.seed}-{split}'), vocab[v])
        with open(out / f'{split}.jsonl', 'w', encoding='utf-8') as f:
            for _ in range(n):
                source, kind, answer = gen.make()
                f.write(json.dumps({'prompt': prompt_text(source), 'source': source, 'kind': kind, 'answer': answer_text(kind, answer)}, ensure_ascii=False) + '\n')
    print('wrote', out)


if __name__ == '__main__':
    main()
