import { describe, expect, it } from 'vitest';
import { matchesGroupFilter } from '../pages/users/userManagement/matchesGroupFilter';

const admin = {
  groupID: '',
  workspaces: [
    { groupId: 'g1', groupName: 'Alpha', role: 'GROUP_ADMIN' },
    { groupId: 'g2', groupName: 'Beta', role: 'GROUP_ADMIN' },
  ],
};

describe('matchesGroupFilter', () => {
  it('matches everyone for All', () => {
    expect(matchesGroupFilter({ groupID: '' }, 'All')).toBe(true);
  });

  it('matches a user in several groups by any one of them', () => {
    expect(matchesGroupFilter(admin, 'g1')).toBe(true);
    expect(matchesGroupFilter(admin, 'g2')).toBe(true);
    expect(matchesGroupFilter(admin, 'g3')).toBe(false);
  });

  it('matches by primary group and by pending invite', () => {
    expect(matchesGroupFilter({ groupID: 'g3' }, 'g3')).toBe(true);
    expect(
      matchesGroupFilter({ groupID: '', pendingInvites: [{ inviteId: 'i', groupId: 'g4', expired: true }] }, 'g4')
    ).toBe(true);
  });
});
