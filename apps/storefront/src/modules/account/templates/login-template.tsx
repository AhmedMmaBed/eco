"use client"

import { useState } from "react"

import Register from "@modules/account/components/register"
import ForgotPassword from "@modules/account/components/forgot-password"
import Login from "@modules/account/components/login"

export enum LOGIN_VIEW {
  SIGN_IN = "sign-in",
  REGISTER = "register",
  FORGOT = "forgot",
}

const LoginTemplate = ({ whatsappWelcome = false }: { whatsappWelcome?: boolean }) => {
  const [currentView, setCurrentView] = useState<LOGIN_VIEW>(LOGIN_VIEW.SIGN_IN)

  return (
    <div className="w-full flex justify-center small:justify-start px-0 small:px-8 py-8">
      {currentView === LOGIN_VIEW.FORGOT ? (
        <ForgotPassword onBack={() => setCurrentView(LOGIN_VIEW.SIGN_IN)} />
      ) : currentView === LOGIN_VIEW.SIGN_IN ? (
        <Login setCurrentView={setCurrentView} />
      ) : (
        <Register setCurrentView={setCurrentView} whatsappWelcome={whatsappWelcome} />
      )}
    </div>
  )
}

export default LoginTemplate
