import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { newUser } = await req.json()
    
    console.log('New user signup:', newUser)

    if (!RESEND_API_KEY) {
      console.error('RESEND_API_KEY not configured')
      return new Response(
        JSON.stringify({ success: false, message: 'Email service not configured' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    // Create Supabase client to fetch admin emails
    const supabase = createClient(SUPABASE_URL!, SUPABASE_SERVICE_ROLE_KEY!)

    // Get all Developers and Admins
    const { data: admins, error: adminError } = await supabase
      .from('users')
      .select('email, full_name, role')
      .in('role', ['Developer', 'Admin'])

    if (adminError) {
      console.error('Error fetching admins:', adminError)
      return new Response(
        JSON.stringify({ success: false, message: 'Failed to fetch admin users' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    if (!admins || admins.length === 0) {
      console.log('No admins to notify')
      return new Response(
        JSON.stringify({ success: true, message: 'No admins to notify' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    const adminEmails = admins.map(a => a.email).filter(Boolean)
    console.log('Notifying admins:', adminEmails)

    // Format signup time
    const signupTime = new Date().toLocaleString('en-NG', {
      dateStyle: 'full',
      timeStyle: 'short',
    })

    // Create email HTML
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1e40af; color: white; padding: 20px; text-align: center;">
          <h1 style="margin: 0;">🔔 NOLT Finance</h1>
        </div>
        <div style="padding: 30px; background: #f9fafb;">
          <h2 style="color: #1e40af; margin-top: 0;">New User Signup</h2>
          <p>A new user has signed up to the NOLT Finance Loan Management System.</p>
          
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #1e40af;">
            <p style="margin: 5px 0;"><strong>Name:</strong> ${newUser.full_name || 'Not provided'}</p>
            <p style="margin: 5px 0;"><strong>Email:</strong> ${newUser.email}</p>
            <p style="margin: 5px 0;"><strong>Role:</strong> ${newUser.role || 'Viewer'}</p>
            <p style="margin: 5px 0;"><strong>Signup Time:</strong> ${signupTime}</p>
          </div>
          
          <p>Please review this user and update their role if necessary.</p>
          
          <div style="margin-top: 20px;">
            <a href="https://your-app-url.com/users" 
               style="background: #1e40af; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
              View Users
            </a>
          </div>
          
          <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
            This is an automated notification from NOLT Finance Loan Management System.
          </p>
        </div>
        <div style="background: #e5e7eb; padding: 15px; text-align: center; font-size: 12px; color: #6b7280;">
          <p style="margin: 0;">© 2025 NOLT Finance. All rights reserved.</p>
        </div>
      </div>
    `

    // Send email via Resend
    const emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: 'NOLT Finance <noreply@push.noltfinance.com>',
        to: adminEmails,
        subject: `🔔 New User Signup: ${newUser.full_name || newUser.email}`,
        html: emailHtml,
      }),
    })

    const emailResult = await emailResponse.json()
    console.log('Email result:', emailResult)

    // Log notification
    await supabase.from('logs').insert({
      event_type: 'NEW_USER_NOTIFICATION',
      details: {
        new_user_email: newUser.email,
        notified_admins: adminEmails,
        email_result: emailResult,
      },
    })

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: `Notified ${adminEmails.length} admin(s)`,
        admins: adminEmails,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error) {
    console.error('Error:', error)
    return new Response(
      JSON.stringify({ success: false, message: String(error) }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    )
  }
})