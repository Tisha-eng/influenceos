const hourInIndia = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function dashboardGreeting(now = new Date()) {
  const hour = Number(hourInIndia.format(now));
  if (hour >= 22 || hour < 5) return 'Hi night owl';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
