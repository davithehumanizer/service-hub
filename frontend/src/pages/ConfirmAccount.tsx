import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ImageLight from '../assets/img/forgot-password-office.jpeg'
import ImageDark from '../assets/img/forgot-password-office-dark.jpeg'
import { authService } from '../services/authService';
import { Button } from '@windmill/react-ui';


const ConfirmAccount = () => {
  const { t } = useTranslation();
  const { token = window.location.hash.slice(1) } = useParams<{ token?: string }>();
  const [status, setStatus] = useState<'pending' | 'confirmed' | 'refused'>('pending');
  useEffect(() => {
    const confirm = async () => {
      const response = await authService.confirmAccount(token);
      setStatus(response.ok ? 'confirmed' : 'refused');
    };

    if (token) {
      confirm();
    } else {
      setStatus('refused');
    }
  }, [token]);

  return (
    <div className="flex items-center min-h-screen p-6 bg-gray-50 dark:bg-gray-900">
      <div className="flex-1 h-full max-w-4xl mx-auto overflow-hidden bg-white rounded-lg shadow-xl dark:bg-gray-800">
        <div className="flex flex-col overflow-y-auto md:flex-row">
          <div className="h-32 md:h-auto md:w-1/2">
            <img
              aria-hidden="true"
              className="object-cover w-full h-full dark:hidden"
              src={ImageLight}
              alt="Office"
            />
            <img
              aria-hidden="true"
              className="hidden object-cover w-full h-full dark:block"
              src={ImageDark}
              alt="Office"
            />
          </div>
          <main className="flex items-center justify-center p-6 sm:p-12 md:w-1/2">
            <div className="w-full">
              <h1 className="mb-4 text-xl font-semibold text-gray-700 dark:text-gray-200">
                {t('auth.confirmAccount.title')}
              </h1>
              {status !== 'pending' && (
                <>
                  {status === 'confirmed' ? (
                    <p className="dark:text-customgreen">{t('auth.confirmAccount.success')}</p>
                  ) : (
                    <p className="text-gray-700 dark:text-gray-300">
                      {t('auth.confirmAccount.expired')}{' '}
                      <Link to="/forgot-password" className="text-purple-600 underline dark:text-purple-400">
                        {t('auth.confirmAccount.newPassword')}
                      </Link>
                    </p>
                  )}
                  <Link to="/login">
                    <Button tag={"button"} block className="mt-4">
                      {t('auth.confirmAccount.login')}
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
};

export default ConfirmAccount;
