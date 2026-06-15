const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const [inf, camp, pay, overdue, deliverables] = await Promise.all([
      db.query(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status='active') as active,
                COUNT(*) FILTER (WHERE status='negotiating') as negotiating FROM influencers`),
      db.query(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status='active') as active,
                COUNT(*) FILTER (WHERE status='planning') as planning,
                COUNT(*) FILTER (WHERE status='completed') as completed FROM campaigns`),
      db.query(`SELECT COALESCE(SUM(amount) FILTER (WHERE status='pending'),0) as pending,
                COALESCE(SUM(amount) FILTER (WHERE status='overdue'),0) as overdue,
                COALESCE(SUM(amount) FILTER (WHERE status='paid'),0) as paid FROM payments`),
      db.query(`SELECT COUNT(*) as count FROM payments WHERE status='overdue'`),
      db.query(`SELECT ci.status, COUNT(*) as count FROM campaign_influencers ci
                JOIN campaigns c ON c.id = ci.campaign_id WHERE c.status='active'
                GROUP BY ci.status`),
    ]);

    // Recent activity
    const activity = await db.query(
      `SELECT al.*, u.name as user_name FROM activity_log al
       LEFT JOIN users u ON u.id = al.user_id ORDER BY al.created_at DESC LIMIT 10`
    );

    // Active campaign summary
    const activeCampaigns = await db.query(
      `SELECT c.id, c.name, c.status, c.end_date, c.budget_total, c.budget_spent,
        cl.name as client_name,
        COUNT(ci.id) as influencer_count,
        COUNT(ci.id) FILTER (WHERE ci.status='published') as published_count
       FROM campaigns c
       LEFT JOIN clients cl ON cl.id = c.client_id
       LEFT JOIN campaign_influencers ci ON ci.campaign_id = c.id
       WHERE c.status IN ('active','planning')
       GROUP BY c.id, cl.name ORDER BY c.end_date ASC NULLS LAST LIMIT 5`
    );

    res.json({
      influencers: inf.rows[0],
      campaigns: camp.rows[0],
      payments: pay.rows[0],
      overdue_payments: overdue.rows[0].count,
      deliverable_statuses: deliverables.rows,
      recent_activity: activity.rows,
      active_campaigns: activeCampaigns.rows,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
