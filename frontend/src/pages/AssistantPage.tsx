import { lazy } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@mantine/core';
import { useConsent } from '../hooks/useConsent';
import { getConsent, saveConsent } from '../services/consent';

const RetorikAssistant = lazy(() => import('../components/RetorikAssistant'));

/** The information agent, or the way to turn it on: it runs on outside services. */
function AssistantPage() {
  const { t } = useTranslation();
  const allowed = useConsent('assistant');

  if (allowed) return <RetorikAssistant />;

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <span className="material-symbols-outlined text-5xl text-pink-600 dark:text-pink-400" aria-hidden="true">
          smart_toy
        </span>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{t('cookies.assistantOff')}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">{t('cookies.categories.assistant.text')}</p>
        <Button onClick={() => saveConsent({ ...getConsent()?.choices, assistant: true })}>
          {t('cookies.assistantTurnOn')}
        </Button>
      </div>
    </div>
  );
}

export default AssistantPage;
