// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CapacityCredit} from "../src/CapacityCredit.sol";
import {Redeemer} from "../src/Redeemer.sol";
import {BidCapHook} from "../src/BidCapHook.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";

contract DayAheadTest is Test {
    address provider = address(0xA11CE);
    address agent = address(0xB0B);
    address auctionA = address(0xA1);
    address auctionB = address(0xA2);
    Redeemer redeemer;
    CapacityCredit credit;
    BidCapHook hook;

    function setUp() public {
        redeemer = new Redeemer(provider);
        credit = new CapacityCredit("DayAhead test", "DAT", provider, address(redeemer), 1000e18,
            uint64(block.timestamp), uint64(block.timestamp + 1 days), 1000);
        vm.prank(provider);
        redeemer.register(address(credit));
        vm.prank(provider);
        credit.transfer(agent, 10e18);
        hook = new BidCapHook(provider, 0.02 ether);
    }

    function test_spendBurnsAndEmits() public {
        bytes32 job = keccak256("job-1");
        vm.expectEmit(true, true, true, true, address(redeemer));
        emit Redeemer.Spent(address(credit), agent, 1e18, job);
        vm.prank(agent);
        redeemer.spend(address(credit), 1e18, job);
        assertEq(credit.balanceOf(agent), 9e18);
        assertEq(credit.totalSupply(), 999e18);
    }

    function test_jobCannotBeReused() public {
        bytes32 job = keccak256("job-1");
        vm.startPrank(agent);
        redeemer.spend(address(credit), 1e18, job);
        vm.expectRevert(abi.encodeWithSelector(Redeemer.JobAlreadyUsed.selector, job));
        redeemer.spend(address(credit), 1e18, job);
        vm.stopPrank();
    }

    function test_jobIsSpentPerSpender() public {
        address other = address(0xCAFE);
        vm.prank(provider);
        credit.transfer(other, 10e18);
        bytes32 job = keccak256("job-shared");
        vm.prank(agent);
        redeemer.spend(address(credit), 1e18, job);
        assertTrue(redeemer.jobUsed(agent, job));
        assertFalse(redeemer.jobUsed(other, job)); // a front-runner cannot consume someone else's job id
        vm.prank(other);
        redeemer.spend(address(credit), 1e18, job); // would revert JobAlreadyUsed if the map were global
        assertEq(credit.balanceOf(other), 9e18);
    }

    function test_onlyRedeemerBurns() public {
        vm.expectRevert(CapacityCredit.NotRedeemer.selector);
        credit.burnFrom(agent, 1e18);
    }

    function test_outsideWindowReverts() public {
        vm.warp(block.timestamp + 2 days);
        vm.prank(agent);
        vm.expectRevert();
        redeemer.spend(address(credit), 1e18, keccak256("late"));
    }

    function test_unknownCreditReverts() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Redeemer.UnknownCredit.selector, address(0xDEAD)));
        redeemer.spend(address(0xDEAD), 1e18, keccak256("x"));
    }

    function test_hookCapsEachAgentPerAuction() public {
        vm.prank(provider);
        hook.setAgent(agent, true);
        vm.prank(auctionA);
        hook.validate(0, 0.015 ether, agent, agent, "");
        vm.prank(auctionA);
        vm.expectRevert(abi.encodeWithSelector(BidCapHook.OverBidderCap.selector, agent, 0.025 ether, 0.02 ether));
        hook.validate(0, 0.01 ether, agent, agent, "");
        vm.prank(auctionB); // a different auction has its own budget
        hook.validate(0, 0.015 ether, agent, agent, "");
    }

    function test_hookRejectsUnregistered() public {
        vm.prank(auctionA);
        vm.expectRevert(abi.encodeWithSelector(BidCapHook.NotRegisteredAgent.selector, agent));
        hook.validate(0, 1, agent, agent, "");
    }
}

// ---- AgentRegistry ---------------------------------------------------------------------------------------------
contract AgentRegistryTest is Test {
    AgentRegistry reg;

    function setUp() public { reg = new AgentRegistry(); }

    function testIdsStartAtOneAndNeverRepeat() public {
        uint256 a = reg.register("research.dayahead.eth", "research.dayahead.eth");
        uint256 b = reg.register("batch.dayahead.eth", "batch.dayahead.eth");
        assertEq(a, 1);
        assertEq(b, 2);
        assertEq(reg.nextAgentId(), 3);
    }

    function testRegisterRecordsOwnerUriAndName() public {
        uint256 id = reg.register("research.dayahead.eth", "research.dayahead.eth");
        AgentRegistry.Agent memory a = reg.getAgent(id);
        assertEq(a.owner, address(this));
        assertEq(a.agentURI, "research.dayahead.eth");
        assertEq(a.ensName, "research.dayahead.eth");
        assertEq(reg.ownerOf(id), address(this));
    }

    function testEmptyUriIsRefused() public {
        vm.expectRevert(AgentRegistry.EmptyURI.selector);
        reg.register("", "x.eth");
    }

    function testOnlyOwnerCanChangeTheName() public {
        uint256 id = reg.register("a.eth", "a.eth");
        vm.prank(address(0xBEEF));
        vm.expectRevert(abi.encodeWithSelector(AgentRegistry.NotAgentOwner.selector, id, address(0xBEEF)));
        reg.setAgentENS(id, "b.eth");
    }

    function testUnknownAgentIsRefused() public {
        vm.expectRevert(abi.encodeWithSelector(AgentRegistry.UnknownAgent.selector, 42));
        reg.getAgent(42);
    }

    function testRegistrationKeyMatchesEnsip25() public {
        string memory k = reg.registrationKey("0x0001000003aa36a71400000000000000000000000000000000000000ff", 167);
        assertEq(k, "agent-registration[0x0001000003aa36a71400000000000000000000000000000000000000ff][167]");
    }
}
