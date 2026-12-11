import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { SegmentedControl } from "@mantine/core";
import { AppDispatch, RootState } from "../../stores/globalStore";
import { selectUserType } from "../../stores/authSlice";
import { loadMembership, selectSpace, setSpace, Space } from "../../stores/trackingSlice";

/**
 * The organization one is in, read again once per visit: a member removed
 * since sees their own space only. Not for a guest nor a contributor, whose
 * role has no tracking.use.
 */
export const useMembership = () => {
  const dispatch = useDispatch<AppDispatch>();
  const userType = useSelector(selectUserType);
  const tracks = userType === "customer" || userType === "repairer" || userType === "admin";
  useEffect(() => {
    if (tracks) dispatch(loadMembership());
  }, [tracks, dispatch]);
  return useSelector((state: RootState) => (tracks ? state.tracking.membership : null));
};

/** Personal or the organization's: shown to a member only (docs/device-tracking.md §8). */
const SpaceSelector = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const membership = useSelector((state: RootState) => state.tracking.membership);
  const space = useSelector(selectSpace);
  if (!membership) return null;
  return (
    <SegmentedControl
      className={className}
      aria-label={t("tracking.space.label")}
      value={space}
      onChange={(value) => dispatch(setSpace(value as Space))}
      data={[
        { value: "personal", label: t("tracking.space.personal") },
        { value: "organization", label: membership.name },
      ]}
    />
  );
};

export default SpaceSelector;
