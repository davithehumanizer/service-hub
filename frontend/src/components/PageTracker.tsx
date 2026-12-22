import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { loggedPath, telemetry } from '../services/telemetry.service';

const PageTracker = () => {
  const location = useLocation();

  useEffect(() => {
    // Log page view whenever location changes
    telemetry.logAction('page_view', {
      path: loggedPath(location.pathname),
    });
  }, [location]);

  return null;
};

export default PageTracker;
