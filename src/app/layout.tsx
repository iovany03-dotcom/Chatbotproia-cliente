import './globals.css'
import CopilotFloatingWidget from '@/components/CopilotFloatingWidget'
import PushAutoSync from '@/components/PushAutoSync'
import AppVersionCheck from '@/components/AppVersionCheck'
import VoicePhone from '@/components/VoicePhone'
import SuspensionNotice from '@/components/SuspensionNotice'

export const metadata = {
  title: 'ChatbotProIA Builder',
  description: 'Visual Chatbot Builder and Inbox Simulator',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'ChatbotProIA',
  },
}

export const viewport = {
  themeColor: '#FFD400',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                if (localStorage.getItem('theme') === 'dark' || (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                  document.documentElement.classList.add('dark');
                } else {
                  document.documentElement.classList.remove('dark');
                }
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body>
        {children}
        <CopilotFloatingWidget />
        <VoicePhone />
        <PushAutoSync />
        <AppVersionCheck />
        <SuspensionNotice />
      </body>
    </html>
  )
}
