import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const TERMII_API_KEY = Deno.env.get('TERMII_API_KEY')
const TERMII_SENDER_ID = Deno.env.get('TERMII_SENDER_ID')
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')

interface Loan {
  id: string
  customer_name: string
  account_number: string
  phone_number: string
  email_address: string | null
  loan_amount: number
  outstanding_balance: number
  due_date: string
  status: string
  last_reminder_sent: string | null
}

interface Template {
  id: string
  name: string
  type: 'SMS' | 'Email'
  category: string
  subject: string | null
  content: string
  is_default: boolean
}

interface ScheduleConfig {
  id: string
  name: string
  days_before_due: number
  template_id: string
  send_sms: boolean
  send_email: boolean
  is_active: boolean
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  
  const results = {
    processed: 0,
    smsSent: 0,
    emailSent: 0,
    failed: 0,
    skipped: 0,
    details: [] as string[],
  }

  try {
    console.log('🕐 Starting automated reminder check...')

    // Get active schedule configurations
    const { data: schedules, error: scheduleError } = await supabase
      .from('reminder_schedules')
      .select('*')
      .eq('is_active', true)

    if (scheduleError) {
      console.error('Error fetching schedules:', scheduleError)
      // If table doesn't exist, use default schedule
    }

    // Default schedule if no custom schedules exist
    const activeSchedules: ScheduleConfig[] = schedules?.length ? schedules : [
      { id: 'default-3', name: '3 Days Before', days_before_due: 3, template_id: '', send_sms: true, send_email: true, is_active: true },
      { id: 'default-1', name: '1 Day Before', days_before_due: 1, template_id: '', send_sms: true, send_email: false, is_active: true },
      { id: 'default-0', name: 'Due Today', days_before_due: 0, template_id: '', send_sms: true, send_email: true, is_active: true },
    ]

    // Get default templates
    const { data: templates } = await supabase
      .from('message_templates')
      .select('*')
      .eq('is_default', true)

    const defaultSmsTemplate = templates?.find(t => t.type === 'SMS' && t.category === 'first_reminder')
    const defaultEmailTemplate = templates?.find(t => t.type === 'Email' && t.category === 'first_reminder')

    // Process each schedule
    for (const schedule of activeSchedules) {
      console.log(`\n📅 Processing schedule: ${schedule.name} (${schedule.days_before_due} days before)`)

      // Calculate target date
      const targetDate = new Date()
      targetDate.setDate(targetDate.getDate() + schedule.days_before_due)
      const targetDateStr = targetDate.toISOString().split('T')[0]

      console.log(`Looking for loans due on: ${targetDateStr}`)

      // Get loans due on target date
      const { data: loans, error: loansError } = await supabase
        .from('loans')
        .select('*')
        .eq('status', 'Active')
        .gte('due_date', targetDateStr)
        .lt('due_date', targetDateStr + 'T23:59:59')
        .gt('outstanding_balance', 0)

      if (loansError) {
        console.error('Error fetching loans:', loansError)
        continue
      }

      if (!loans || loans.length === 0) {
        console.log('No loans found for this date')
        results.details.push(`${schedule.name}: No loans due`)
        continue
      }

      console.log(`Found ${loans.length} loans due on ${targetDateStr}`)

      // Process each loan
      for (const loan of loans) {
        results.processed++

        // Check if reminder already sent today
        if (loan.last_reminder_sent) {
          const lastSent = new Date(loan.last_reminder_sent).toDateString()
          const today = new Date().toDateString()
          if (lastSent === today) {
            console.log(`Skipping ${loan.customer_name} - already reminded today`)
            results.skipped++
            continue
          }
        }

        // Get template content
        const smsTemplate = schedule.template_id 
          ? templates?.find(t => t.id === schedule.template_id)
          : defaultSmsTemplate

        const emailTemplate = defaultEmailTemplate

        // Replace variables in template
        const replaceVars = (content: string) => {
          return content
            .replace(/{customer_name}/g, loan.customer_name)
            .replace(/{account_number}/g, loan.account_number)
            .replace(/{loan_amount}/g, formatCurrency(loan.loan_amount))
            .replace(/{outstanding_balance}/g, formatCurrency(loan.outstanding_balance))
            .replace(/{due_date}/g, formatDate(loan.due_date))
            .replace(/{phone_number}/g, loan.phone_number)
            .replace(/{email}/g, loan.email_address || '')
        }

        // Send SMS
        if (schedule.send_sms && smsTemplate && TERMII_API_KEY) {
          try {
            const message = replaceVars(smsTemplate.content)
            const phone = formatPhone(loan.phone_number)

            const smsResponse = await fetch('https://v3.api.termii.com/api/sms/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                to: phone,
                from: TERMII_SENDER_ID || 'NOLT',
                sms: message,
                type: 'plain',
                channel: 'generic',
                api_key: TERMII_API_KEY,
              }),
            })

            const smsResult = await smsResponse.json()
            console.log(`SMS to ${loan.customer_name}:`, smsResult)

            // Log notification
            await supabase.from('notifications').insert({
              loan_id: loan.id,
              type: 'SMS',
              status: smsResult.message_id ? 'Sent' : 'Failed',
              message_content: message,
              sent_at: smsResult.message_id ? new Date().toISOString() : null,
              delivery_status: `Auto: ${schedule.name}`,
            })

            if (smsResult.message_id) {
              results.smsSent++
            } else {
              results.failed++
            }
          } catch (err) {
            console.error(`SMS failed for ${loan.customer_name}:`, err)
            results.failed++
          }
        }

        // Send Email
        if (schedule.send_email && emailTemplate && loan.email_address && RESEND_API_KEY) {
          try {
            const htmlBody = replaceVars(emailTemplate.content)
            const subject = emailTemplate.subject || 'Loan Payment Reminder - NOLT Finance'

            const emailResponse = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${RESEND_API_KEY}`,
              },
              body: JSON.stringify({
                from: 'NOLT Finance <noreply@push.noltfinance.com>',
                to: [loan.email_address],
                subject: subject,
                html: htmlBody,
              }),
            })

            const emailResult = await emailResponse.json()
            console.log(`Email to ${loan.customer_name}:`, emailResult)

            // Log notification
            await supabase.from('notifications').insert({
              loan_id: loan.id,
              type: 'Email',
              status: emailResult.id ? 'Sent' : 'Failed',
              message_content: htmlBody,
              sent_at: emailResult.id ? new Date().toISOString() : null,
              delivery_status: `Auto: ${schedule.name}`,
            })

            if (emailResult.id) {
              results.emailSent++
            } else {
              results.failed++
            }
          } catch (err) {
            console.error(`Email failed for ${loan.customer_name}:`, err)
            results.failed++
          }
        }

        // Update last_reminder_sent
        await supabase
          .from('loans')
          .update({ last_reminder_sent: new Date().toISOString() })
          .eq('id', loan.id)
      }

      results.details.push(`${schedule.name}: ${loans.length} loans processed`)
    }

    // Log the cron run
    await supabase.from('logs').insert({
      event_type: 'AUTO_REMINDER_RUN',
      details: results,
    })

    console.log('\n✅ Auto-reminder completed:', results)

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Auto-reminder check completed',
        results,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error) {
    console.error('Auto-reminder error:', error)
    return new Response(
      JSON.stringify({ success: false, message: String(error) }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    )
  }
})

// Helper functions
function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 0,
  }).format(amount)
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-NG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function formatPhone(phone: string): string {
  let cleaned = phone.replace(/\D/g, '')
  if (cleaned.startsWith('0')) {
    cleaned = '234' + cleaned.slice(1)
  } else if (!cleaned.startsWith('234')) {
    cleaned = '234' + cleaned
  }
  return cleaned
}