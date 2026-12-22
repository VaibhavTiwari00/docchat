/**
 * Builds eval/docs/handbook.pdf: the handbook of a made-up company, one section per page.
 * Every fact in it is invented, so the model cannot know the answers from its training
 * data: a correct answer proves that retrieval found the right text. It also means no
 * real private document is sent to the AI providers. Run: npx tsx scripts/make-eval-doc.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';

const sections: { title: string; paragraphs: string[] }[] = [
  {
    title: 'Welcome to Nimbus Robotics',
    paragraphs: [
      'Nimbus Robotics Pvt Ltd was founded in 2017 in Pune by Meera Kulkarni. Our head office is in Baner, Pune, and we build warehouse robots sold under the Sparrow product line.',
      'We are 340 people across engineering, operations, sales and support. This handbook explains how we work, what you can expect from the company, and what the company expects from you.',
      'This is handbook version 4.2, effective from 1 April 2026. If anything here is unclear, write to the People team at people@nimbus.example.',
      'Our mission is to make warehouses safer by moving heavy loads with robots instead of people. Our first robot, the Sparrow S1, shipped in 2019; the current model is the Sparrow S4, which can carry up to 180 kg.',
      'Besides the Pune head office, we have a service centre in Chennai and a small sales office in Gurugram. All three locations follow this handbook unless a local rule says otherwise.',
    ],
  },
  {
    title: 'Working hours and hybrid work',
    paragraphs: [
      'Core hours are 10:30 to 16:00. Everyone should be reachable during core hours. You may start your day at any time between 8:00 and 11:00, as long as you complete a full working day.',
      'We follow a hybrid model with three office days a week. Tuesday and Thursday are mandatory office days for every team; the third day is chosen by your team.',
      'Friday afternoons are Focus Afternoons: no internal meetings may be scheduled after 14:00 on Fridays, so that people can do deep work.',
      'Field service engineers follow a separate roster shared by the operations team every month, because customer sites run in shifts.',
      'Overtime beyond 9 hours in a day must be approved by your manager in advance. Approved overtime is compensated with time off within the same month, not with extra pay.',
    ],
  },
  {
    title: 'Leave policy',
    paragraphs: [
      'Every employee gets 12 casual leave days, 18 earned leave days and 10 sick leave days per calendar year.',
      'Unused earned leave can be carried forward to the next year, up to a maximum balance of 30 days. Casual leave cannot be carried forward and lapses on 31 December.',
      'Apply for leave on the NimbusDesk portal. Leave longer than two days must be requested at least 5 working days in advance. Sick leave of more than 3 days in a row needs a medical certificate.',
      'Company holidays are announced every December for the next year. We observe 11 public holidays, and each employee may also pick 2 optional holidays from the published list.',
      'Leave during the last two weeks of March, our financial year end, needs approval from your department head because most teams have deadlines then.',
    ],
  },
  {
    title: 'Special leave',
    paragraphs: [
      'Maternity leave is 26 weeks with full pay. Paternity leave is 15 days with full pay and must be taken within 3 months of the birth or adoption.',
      'Bereavement leave of 5 days is available on the death of a close family member.',
      'After completing 4 years of service, employees receive a Recharge Week: 5 extra days of paid leave, to be used within 12 months of the work anniversary.',
      'Employees may take up to 3 days of paid volunteering leave each year to work with a registered charity. Share the charity details with the People team before you go.',
      'Unpaid leave of up to 3 months can be granted for study or personal reasons after 2 years of service. Your role is kept open during this time.',
    ],
  },
  {
    title: 'Travel and reimbursement',
    paragraphs: [
      'Claim business expenses using Form NR-14 within 30 days of the expense. Claims submitted later than 30 days are not reimbursed.',
      'Domestic flights are economy class only and should be booked at least 7 days before travel. Hotel stays are capped at Rs 4,500 per night in metro cities and Rs 3,000 per night elsewhere.',
      'While travelling, you receive a daily meal allowance of Rs 900. Alcohol is never reimbursed.',
      'International travel needs approval from a director at least 21 days before departure. The travel desk books all international flights; do not book them yourself.',
      'Local travel to customer sites is reimbursed at Rs 12 per kilometre for a car and Rs 5 per kilometre for a two-wheeler. Attach the trip log to your claim.',
    ],
  },
  {
    title: 'Equipment',
    paragraphs: [
      'Every employee receives a ThinkPad laptop on their first day. Laptops are replaced every 4 years, or earlier if repair is not possible.',
      'For working from home, you can claim a one-time home office allowance of Rs 15,000 for a chair, desk or monitor.',
      "Report a lost or stolen laptop to it-help@nimbus.example within 24 hours. If the loss was caused by negligence, the employee pays 20 percent of the laptop's depreciated value.",
      'Engineers who need extra hardware, such as a second monitor or a test device, can request it on NimbusDesk. Requests are usually approved within 5 working days.',
      'Company phones are given only to field service engineers and the sales team. Everyone else receives a monthly phone allowance of Rs 800.',
    ],
  },
  {
    title: 'IT and security',
    paragraphs: [
      'Passwords must be at least 14 characters long and must be changed every 180 days. Multi-factor authentication through the Nimbus Authenticator app is required for all systems.',
      'Visitors may use the Nimbus-Guest wifi network. Its password changes every Monday and is shown at the reception desk.',
      'USB drives are not allowed on lab machines. If you receive a suspicious email, use the Report Phishing button in your mail client instead of forwarding it.',
      'Customer data and robot telemetry must stay on company systems. Never copy them to personal cloud storage or personal devices.',
      'Lock your screen whenever you leave your desk. Security spot checks happen every month, and an unlocked screen is reported to your manager.',
    ],
  },
  {
    title: 'Robot lab safety',
    paragraphs: [
      'Safety shoes are mandatory in Lab B at all times. Never enter the red floor zone while a robot is powered on.',
      'A maximum of 2 people may work inside a test cell at the same time. An emergency stop drill is held every quarter and attendance is compulsory for lab staff.',
      'The lab is open from 9:00 to 20:00. Working in the lab after hours needs written approval from the lab lead, Arjun Sethi.',
      "Every robot under test must carry a yellow tag with the test owner's name and the date. Untagged robots are switched off by the lab staff.",
      'Report every incident in the lab, even one with no injury, in the safety log within the same day. The safety committee reviews the log every month.',
    ],
  },
  {
    title: 'Learning and growth',
    paragraphs: [
      'Each employee has a learning budget of Rs 40,000 per year for courses, books and certifications.',
      'If the company pays for you to attend a conference, you must share a two-page summary with your team within 2 weeks of returning.',
      'New joiners are matched with a mentor through the Pair Up programme, which runs for 6 months.',
      'Every quarter, engineering hosts a Demo Day where any team can show what it has built. Demo Day is held on the last Friday of the quarter.',
      'Internal job openings are posted on NimbusDesk before they are advertised outside. You can apply for an internal role after 18 months in your current team.',
    ],
  },
  {
    title: 'Performance and pay',
    paragraphs: [
      'Performance reviews happen twice a year, in April and October. Each review gives a rating from 1 to 5.',
      'Salary is credited on the last working day of every month. The annual performance bonus is paid in June.',
      'If you refer a candidate who is hired, you receive a referral bonus of Rs 50,000 after the new hire completes 90 days.',
      'Promotions are decided once a year in the April review cycle. Your manager proposes the promotion and a panel of two senior leaders reviews it.',
      'Salary slips are available on NimbusDesk. Questions about deductions or tax should go to payroll@nimbus.example.',
    ],
  },
  {
    title: 'Conduct and grievances',
    paragraphs: [
      'We expect respectful behaviour from everyone. Harassment of any kind leads to disciplinary action, up to termination.',
      'Raise a grievance by writing to grievance@nimbus.example. The grievance cell responds within 7 working days.',
      'If you prefer not to share your name, use the anonymous Speak Up form on NimbusDesk. Retaliation against anyone who raises a concern is not tolerated.',
      'Gifts from customers or suppliers worth more than Rs 2,000 must be declared to the compliance team. Cash gifts must always be refused.',
      'Speaking to the media about Nimbus needs prior approval from the communications team. Personal social media posts must not share customer names or unreleased products.',
    ],
  },
  {
    title: 'Leaving the company',
    paragraphs: [
      "The notice period is 60 days for employees and 90 days for people managers. With your manager's approval, up to half of the notice period can be bought out.",
      'Return your laptop, ID card and any other company equipment on your last working day.',
      'The full and final settlement is paid within 45 days of your last working day, and the experience letter is issued within 7 days.',
      'Every leaving employee has an exit interview with the People team. The feedback is shared with leadership without your name.',
      'Former employees may rejoin Nimbus. If you rejoin within 2 years, your previous years of service count towards the Recharge Week.',
    ],
  },
];

/** Splits text into lines that fit the given width at the given font size. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);

for (const [index, section] of sections.entries()) {
  const page = doc.addPage([595, 842]);
  let y = 780;
  page.drawText(`${index + 1}. ${section.title}`, { x: 40, y, size: 16, font: bold });
  y -= 36;
  for (const paragraph of section.paragraphs) {
    for (const line of wrap(paragraph, font, 11, 515)) {
      page.drawText(line, { x: 40, y, size: 11, font });
      y -= 16;
    }
    y -= 12;
  }
  page.drawText(`Nimbus Robotics Employee Handbook v4.2 - page ${index + 1}`, {
    x: 40,
    y: 30,
    size: 8,
    font,
  });
}

mkdirSync('eval/docs', { recursive: true });
writeFileSync('eval/docs/handbook.pdf', await doc.save());
console.log(`eval/docs/handbook.pdf: ${sections.length} pages`);
