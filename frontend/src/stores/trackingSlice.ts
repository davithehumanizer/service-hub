import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { logout, logoutUser, loginUser } from "./authSlice";
import { Membership, organizationService } from "../services/organizationService";

export type Space = "personal" | "organization";

interface TrackingState {
  /** The space the selector shows (docs/device-tracking.md §8). */
  space: Space;
  /** The organization one is in; read again at each visit. */
  membership: Membership | null;
}

const initialState: TrackingState = { space: "personal", membership: null };

export const loadMembership = createAsyncThunk("tracking/loadMembership", async () => {
  return (await organizationService.me()).membership;
});

const trackingSlice = createSlice({
  name: "tracking",
  initialState,
  reducers: {
    setSpace: (state, action: PayloadAction<Space>) => {
      state.space = action.payload;
    },
    setMembership: (state, action: PayloadAction<Membership | null>) => {
      state.membership = action.payload;
      if (!action.payload) state.space = "personal";
    },
  },
  extraReducers: (builder) => {
    // The thunk ends the session whether or not the server accepted it; a
    // new account must not find the former one's organization.
    builder
      .addCase(loadMembership.fulfilled, (state, action) => {
        state.membership = action.payload;
        // Removed from it since: back to one's own devices.
        if (!action.payload) state.space = "personal";
      })
      .addCase(logout, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(logoutUser.rejected, () => initialState)
      .addCase(loginUser.fulfilled, () => initialState);
  },
});

/** The space shown: one's own, unless one is in an organization and chose it. */
export const selectSpace = (state: { tracking: TrackingState }): Space =>
  state.tracking.membership ? state.tracking.space : "personal";

export const { setSpace, setMembership } = trackingSlice.actions;
export default trackingSlice.reducer;
