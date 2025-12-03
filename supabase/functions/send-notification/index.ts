import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { type, phone, email, message, subject, htmlBody } = await req.json()

    // Get API keys from environment secrets (set by developer in Supabase dashboard)
    const TERMII_API_KEY = Deno.env.get('TERMII_API_KEY')
    const TERMII_SENDER_ID = Deno.env.get('TERMII_SENDER_ID')
    const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')

    // Check if secrets are configured
    if (!TERMII_API_KEY || !TERMII_SENDER_ID) {
      console.error('Missing Termii credentials')
      return new Response(
        JSON.stringify({ 
          success: false, 
          message: 'SMS service not configured. Please ask the developer to set TERMII_API_KEY and TERMII_SENDER_ID in Supabase secrets.' 
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    console.log('Request received:', { type, phone, email: email ? 'yes' : 'no' })

    const result: { success: boolean; message: string; smsResult?: any; emailResult?: any } = { 
      success: false, 
      message: '' 
    }

    // Send SMS via Termii
    if (type === 'sms' || type === 'both') {
      try {
        // Format phone number for Termii (needs country code without +)
        let formattedPhone = phone.replace(/[^\d]/g, '')
        if (formattedPhone.startsWith('0')) {
          formattedPhone = '234' + formattedPhone.substring(1)
        } else if (formattedPhone.startsWith('+')) {
          formattedPhone = formattedPhone.substring(1)
        } else if (!formattedPhone.startsWith('234')) {
          formattedPhone = '234' + formattedPhone
        }

        console.log('Sending SMS to:', formattedPhone)

        const termiiPayload = {
          to: formattedPhone,
          from: TERMII_SENDER_ID,
          sms: message,
          type: 'plain',
          channel: 'generic',
          api_key: TERMII_API_KEY,
        }

        const smsResponse = await fetch('https://v3.api.termii.com/api/sms/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(termiiPayload),
        })

        const smsData = await smsResponse.json()
        console.log('Termii response:', smsData)

        result.smsResult = smsData

        if (smsData.code === 'ok' || smsData.message_id || smsResponse.ok) {
          result.success = true
          result.message = 'SMS sent successfully'
        } else {
          result.message = smsData.message || 'SMS failed'
        }

      } catch (smsError) {
        console.error('SMS Error:', smsError)
        result.message = 'SMS error: ' + String(smsError)
      }
    }

    // Send Email via Resend
    if ((type === 'email' || type === 'both') && email) {
      if (!RESEND_API_KEY) {
        console.error('Missing Resend API key')
        if (type === 'email') {
          return new Response(
            JSON.stringify({ 
              success: false, 
              message: 'Email service not configured. Please ask the developer to set RESEND_API_KEY in Supabase secrets.' 
            }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
          )
        } else {
          result.message += ' | Email not configured'
        }
      } else {
        try {
          console.log('Sending email to:', email)

          const emailPayload = {
            from: 'NOLT Finance <noreply@push.noltfinance.com>',
            to: [email],
            subject: subject || 'Loan Payment Reminder - NOLT Finance',
            html: htmlBody || message,
          }

          const emailResponse = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${RESEND_API_KEY}`,
            },
            body: JSON.stringify(emailPayload),
          })

          const emailData = await emailResponse.json()
          console.log('Resend response:', emailData)

          result.emailResult = emailData

          if (emailData.id || emailResponse.ok) {
            if (type === 'both') {
              result.message += ' | Email sent successfully'
            } else {
              result.success = true
              result.message = 'Email sent successfully'
            }
          } else {
            const errorMsg = emailData.message || emailData.error?.message || 'Unknown error'
            if (type === 'both') {
              result.message += ' | Email failed: ' + errorMsg
            } else {
              result.message = 'Email failed: ' + errorMsg
            }
          }

        } catch (emailError) {
          console.error('Email Error:', emailError)
          if (type === 'both') {
            result.message += ' | Email error: ' + String(emailError)
          } else {
            result.message = 'Email error: ' + String(emailError)
          }
        }
      }
    }

    console.log('Final result:', result)

    return new Response(
      JSON.stringify(result),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error) {
    console.error('Function error:', error)
    return new Response(
      JSON.stringify({ success: false, message: 'Server error: ' + String(error) }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    )
  }
})