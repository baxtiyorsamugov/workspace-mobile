export const aiModules = [
  { key: 'ai_referent', title: 'AI Referent', description: 'Письма, документы и согласования', icon: 'doc.text' },
  { key: 'ai_hisobot', title: 'AI Hisobot', description: 'Личные отчёты и отчёты подразделений', icon: 'chart.bar' },
  { key: 'ai_monthly_reports', title: 'Ойлик ҳисоботлар', description: 'Ежемесячные отчёты и их проверка', icon: 'calendar' },
] as const;

export type AiModule = (typeof aiModules)[number];
