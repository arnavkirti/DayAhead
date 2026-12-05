// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Redeemer} from "../src/Redeemer.sol";
import {BidCapHook} from "../src/BidCapHook.sol";

/// @notice The integration test: the deployed contracts, forked, answering the calls our TypeScript makes.
///
/// The unit tests next door prove our contracts behave in isolation. They cannot prove the addresses a judge clicks
/// are the ones the market uses, or that the calls our agents make are the calls the deployed ABIs accept. This does,
/// by forking Sepolia and asserting against real state — read-only on purpose: a test that writes needs an impersonated
/// minter and fails for reasons that have nothing to do with integration.
///
///   SEPOLIA_RPC_URL=... forge test --match-contract ForkTest -vv
///
/// Without an RPC it skips, so `forge test` stays offline by default.
contract ForkTest is Test {
    uint256 constant SEPOLIA = 11155111;
    string rpc;

    function setUp() public {
        rpc = vm.envOr("SEPOLIA_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, SEPOLIA, "not Sepolia");
    }

    function _redeemer() internal view returns (Redeemer) {
        address deployed = vm.envOr("REDEEMER", address(0));
        require(deployed != address(0), "set REDEEMER in .env to run the fork test");
        return Redeemer(deployed);
    }

    /// The Redeemer the console links has the provider it should, and knows about the credits days published.
    function test_fork_redeemerOnChainMatchesTheSource() public {
        Redeemer r = _redeemer();
        address provider = r.provider();
        assertTrue(provider != address(0), "immutable provider set");

        // A credit from a real delivery day: the Redeemer must recognise it, or every spend would revert
        // UnknownCredit. FORK_CREDIT is one of the addresses in docs/RUNS.md.
        address credit = vm.envOr("FORK_CREDIT", address(0));
        if (credit != address(0)) {
            assertTrue(r.isCredit(credit), "the deployed Redeemer knows the day's credit");
        }
    }

    /// A real auction answers the calls our agents make, with values that make sense.
    function test_fork_liveAuctionReadsAgree() public {
        address auction = vm.envOr("FORK_AUCTION", address(0));
        if (auction == address(0)) return;
        (bool ok, bytes memory data) = auction.staticcall(abi.encodeWithSignature("floorPrice()"));
        assertTrue(ok, "floorPrice() answered");
        assertGt(abi.decode(data, (uint256)), 0, "a real auction has a floor");

        (ok, data) = auction.staticcall(abi.encodeWithSignature("tickSpacing()"));
        assertTrue(ok, "tickSpacing() answered");
        uint256 tick = abi.decode(data, (uint256));
        assertGt(tick, 0, "and a tick");

        (ok, data) = auction.staticcall(abi.encodeWithSignature("clearingPrice()"));
        assertTrue(ok, "clearingPrice() answered");
        assertEq(abi.decode(data, (uint256)) % tick, 0, "the clearing sits on a tick, which our roundUpToTick assumes");
    }

    /// The hook decides exactly one thing per bid, and refuses a stranger before it consults the cap.
    function test_fork_hookGatesRealAuctionAddress() public {
        BidCapHook hook = new BidCapHook(address(this), 0.02 ether);
        address auction = vm.envOr("FORK_AUCTION", address(0x1234));
        address agent = address(0xA11CE);
        hook.setAgent(agent, true);

        // The auction is msg.sender, so impersonate it: the hook keys its running total by auction.
        vm.prank(auction);
        hook.validate(0, 0.01 ether, agent, address(0), "");
        vm.prank(auction);
        vm.expectRevert(abi.encodeWithSelector(BidCapHook.OverBidderCap.selector, agent, 0.03 ether, 0.02 ether));
        hook.validate(0, 0.02 ether, agent, address(0), "");

        vm.prank(auction);
        vm.expectRevert(abi.encodeWithSelector(BidCapHook.NotRegisteredAgent.selector, address(0xBAD)));
        hook.validate(0, 1 wei, address(0xBAD), address(0), "");
    }
}
