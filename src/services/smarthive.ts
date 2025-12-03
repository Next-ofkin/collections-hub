// SmartHive API Service - Using Supabase Edge Function
import { supabase } from '../lib/supabase'

interface NotificationResponse {
  success: boolean
  message: string
  data?: any
}

// Send SMS via Supabase Edge Function
export async function sendSMS(
  phoneNumber: string,
  message: string
): Promise<NotificationResponse> {
  try {
    const { data, error } = await supabase.functions.invoke('send-notification', {
      body: {
        type: 'sms',
        phone: phoneNumber,
        message: message,
      },
    })

    if (error) {
      console.error('SMS Error:', error)
      return { success: false, message: error.message }
    }

    return data as NotificationResponse
  } catch (error) {
    console.error('SMS sending error:', error)
    return { success: false, message: 'Network error while sending SMS' }
  }
}

// Send Email via Supabase Edge Function
export async function sendEmail(
  toEmail: string,
  subject: string,
  htmlBody: string
): Promise<NotificationResponse> {
  try {
    const { data, error } = await supabase.functions.invoke('send-notification', {
      body: {
        type: 'email',
        email: toEmail,
        subject: subject,
        htmlBody: htmlBody,
      },
    })

    if (error) {
      console.error('Email Error:', error)
      return { success: false, message: error.message }
    }

    return data as NotificationResponse
  } catch (error) {
    console.error('Email sending error:', error)
    return { success: false, message: 'Network error while sending email' }
  }
}

// Send Both SMS and Email
export async function sendBoth(
  phoneNumber: string,
  message: string,
  email: string,
  subject: string,
  htmlBody: string
): Promise<NotificationResponse> {
  try {
    const { data, error } = await supabase.functions.invoke('send-notification', {
      body: {
        type: 'both',
        phone: phoneNumber,
        message: message,
        email: email,
        subject: subject,
        htmlBody: htmlBody,
      },
    })

    if (error) {
      console.error('Notification Error:', error)
      return { success: false, message: error.message }
    }

    return data as NotificationResponse
  } catch (error) {
    console.error('Notification sending error:', error)
    return { success: false, message: 'Network error while sending notifications' }
  }
}

// Message templates for loan reminders
export const messageTemplates = {
  firstReminder: (customerName: string, amount: number, dueDate: string) => 
    `Dear ${customerName}, this is a reminder that your loan payment of NGN ${amount.toLocaleString()} is due on ${dueDate}. Please make payment to avoid penalties. Thank you. - NOLT Finance`,
  
  secondReminder: (customerName: string, amount: number) => 
    `Dear ${customerName}, your loan payment of NGN ${amount.toLocaleString()} is now overdue. Please make payment immediately to avoid further penalties. Contact us for assistance. - NOLT Finance`,
  
  finalReminder: (customerName: string, amount: number) => 
    `URGENT: Dear ${customerName}, your loan of NGN ${amount.toLocaleString()} is seriously overdue. Please contact NOLT Finance immediately to discuss payment options and avoid legal action.`,
  
  paymentReceived: (customerName: string, amount: number) => 
    `Dear ${customerName}, we have received your payment of NGN ${amount.toLocaleString()}. Thank you for banking with NOLT Finance.`,
}

export const emailTemplates = {
  reminder: (customerName: string, amount: number, dueDate: string, accountNumber: string) => ({
    subject: 'Loan Payment Reminder - NOLT Finance',
    body: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1e40af; color: white; padding: 20px; text-align: center;">
          <h1 style="margin: 0;">NOLT Finance</h1>
        </div>
        <div style="padding: 30px; background: #f9fafb;">
          <h2 style="color: #1e40af;">Payment Reminder</h2>
          <p>Dear ${customerName},</p>
          <p>This is a friendly reminder about your upcoming loan payment.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <p><strong>Account Number:</strong> ${accountNumber}</p>
            <p><strong>Amount Due:</strong> NGN ${amount.toLocaleString()}</p>
            <p><strong>Due Date:</strong> ${dueDate}</p>
          </div>
          <p>Please ensure payment is made before the due date to avoid penalties.</p>
          <p>If you have already made this payment, please disregard this message.</p>
          <p>Thank you for banking with us.</p>
          <p>Best regards,<br>NOLT Finance Team</p>
        </div>
        <div style="background: #e5e7eb; padding: 15px; text-align: center; font-size: 12px; color: #6b7280;">
          <p>© 2025 NOLT Finance. All rights reserved.</p>
        </div>
      </div>
    `,
  }),
}