import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { loggedPath, telemetry } from '../services/telemetry.service';
import { useConsent } from '../hooks/useConsent';

const PageTracker = () => {
  const location = useLocation();
  const allowed = useConsent('audience');

  useEffect(() => {
    // Log page view whenever location changes; nothing is sent without consent,
    // and accepting counts the page being read.
    telemetry.logAction('page_view', {
      path: loggedPath(location.pathname),
    });
  }, [location, allowed]);

  return null;
};

export default PageTracker;
