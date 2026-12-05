// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {FundToken} from "./FundToken.sol";
import {INavSource} from "./INavSource.sol";
import {LockupModule} from "./modules/LockupModule.sol";
import {Codes, TransferRestricted} from "./Codes.sol";
import {Failure} from "./ICompliance.sol";

/// @notice Mercado secundario unico para todos os fundos registrados. Cada ordem pertence a um fundo;
/// NAV, lockup e token vem do registro desse fundo. Faixa, taxas, tesouraria e moeda sao globais.
contract SecondaryMarket is Ownable, ReentrancyGuard {
    struct Quote {
        uint256 gross;
        uint256 spread;
        uint256 penalty;
        uint256 buyerPays;
        uint256 sellerReceives;
        uint256 treasuryAmount;
    }
    struct Limits { uint256 maxBuyerPays; uint256 minSellerReceives; }
    enum Side {
        Sell,
        Buy
    }

    enum Status {
        Open,
        Settled,
        Cancelled,
        Expired
    }

    struct Order {
        address maker;
        Side side;
        uint256 qty;
        uint256 price;
        uint64 expiresAt;
        Status status;
        address fund;
    }

    struct FundInfo {
        INavSource nav;
        LockupModule lockup;
        bool registered;
        bool paused;
    }

    /// @dev Fonte e horario do NAV lido no aceite, registrados no evento `Settled`.
    struct NavRead {
        uint8 source;
        uint64 ts;
    }

    uint256 public constant BPS = 10_000;
    uint256 public bandBps = 1_000;
    uint256 public nextId = 1;
    uint16 public spreadBps = 100;
    uint16 public penaltyBps = 200;
    uint64 public penaltyAgeSecs = 600;

    IERC20 public immutable usd;
    address public immutable treasury;
    address public factory;

    mapping(uint256 id => Order order) private _orders;
    mapping(address fund => FundInfo info) private _funds;

    error ZeroQuantity();
    error InvalidExpiry();
    error InvalidBandBps();
    error UnknownOrder();
    error NotMaker();
    error MakerCannotAccept();
    error InvalidFeeBps();
    error ZeroPrice();
    error LockupMismatch();
    error ShareTransferFailed();
    error PaymentFailed();
    error TreasuryPaymentFailed();
    error FundNotRegistered(address fund);
    error NotFactory();
    error AlreadyRegistered();
    error ZeroAddress();

    event OrderCreated(
        uint256 indexed id,
        address indexed fund,
        address indexed maker,
        Side side,
        uint256 qty,
        uint256 price,
        uint64 expiresAt
    );
    event OrderCancelled(uint256 indexed id, address indexed fund);
    event BandBpsUpdated(uint256 bandBps);
    event FeesUpdated(uint16 spreadBps, uint16 penaltyBps, uint64 penaltyAgeSecs);
    event SettlementRefused(uint256 indexed id, address indexed fund, uint8 code, uint256 data);
    event Settled(
        uint256 indexed id,
        address indexed fund,
        address buyer,
        address seller,
        uint256 qty,
        uint256 price,
        uint256 buyerPays,
        uint256 sellerReceives,
        uint256 treasuryAmount,
        uint8 source,
        uint64 navTs
    );
    event FactoryUpdated(address factory);
    event FundRegistered(address indexed fund, address nav, address lockup);
    event FundPaused(address indexed fund, bool paused);

    constructor(address owner_, IERC20 usd_, address treasury_) Ownable(owner_) {
        if (address(usd_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        usd = usd_;
        treasury = treasury_;
    }

    function setFactory(address factory_) external onlyOwner {
        factory = factory_;
        emit FactoryUpdated(factory_);
    }

    /// @notice Registra um fundo. So a fabrica; o lockup precisa pertencer ao compliance do fundo.
    function registerFund(FundToken fund, INavSource nav, LockupModule lockup) external {
        if (msg.sender != factory) revert NotFactory();
        if (address(fund) == address(0) || address(nav) == address(0) || address(lockup) == address(0)) {
            revert ZeroAddress();
        }
        if (_funds[address(fund)].registered) revert AlreadyRegistered();
        if (lockup.compliance() != address(fund.compliance())) revert LockupMismatch();
        _funds[address(fund)] = FundInfo(nav, lockup, true, false);
        emit FundRegistered(address(fund), address(nav), address(lockup));
    }

    /// @notice Poder administrativo: fundo pausado nao recebe ordens nem liquida; o criador ainda cancela.
    function pauseFund(address fund, bool paused) external onlyOwner {
        if (!_funds[fund].registered) revert FundNotRegistered(fund);
        _funds[fund].paused = paused;
        emit FundPaused(fund, paused);
    }

    function fundInfo(address fund) external view returns (FundInfo memory) {
        return _funds[fund];
    }

    function navInfo(address fund) external view returns (uint256 usd6, uint64 ts, bool fresh, uint8 source) {
        FundInfo storage info = _funds[fund];
        if (!info.registered) revert FundNotRegistered(fund);
        INavSource.Source src;
        (usd6, ts, fresh, src) = info.nav.navWithSource();
        source = uint8(src);
    }

    function setBandBps(uint256 bandBps_) external onlyOwner {
        if (bandBps_ > BPS) revert InvalidBandBps();
        bandBps = bandBps_;
        emit BandBpsUpdated(bandBps_);
    }

    function setFees(uint16 spreadBps_, uint16 penaltyBps_, uint64 penaltyAgeSecs_) external onlyOwner {
        if (spreadBps_ > BPS || penaltyBps_ > BPS) revert InvalidFeeBps();
        spreadBps = spreadBps_;
        penaltyBps = penaltyBps_;
        penaltyAgeSecs = penaltyAgeSecs_;
        emit FeesUpdated(spreadBps_, penaltyBps_, penaltyAgeSecs_);
    }

    function quote(uint256 id, address taker) public view returns (Quote memory q) {
        Order storage order = _orders[id];
        if (order.maker == address(0)) revert UnknownOrder();
        address seller = order.side == Side.Sell ? order.maker : taker;
        q.gross = order.qty * order.price;
        q.spread = Math.ceilDiv(q.gross * spreadBps, BPS);
        uint256 youngShares = _funds[order.fund].lockup.youngQty(seller, order.qty, penaltyAgeSecs);
        q.penalty = Math.ceilDiv(youngShares * order.price * penaltyBps, BPS);
        q.buyerPays = q.gross + q.spread;
        q.sellerReceives = q.gross > q.penalty ? q.gross - q.penalty : 0;
        q.treasuryAmount = q.spread + q.penalty;
    }

    function accept(uint256 id) external nonReentrant returns (bool settled) {
        return _accept(id, Limits(type(uint256).max, 0));
    }

    function acceptWithLimits(uint256 id, uint256 maxBuyerPays, uint256 minSellerReceives)
        external nonReentrant returns (bool settled)
    {
        return _accept(id, Limits(maxBuyerPays, minSellerReceives));
    }

    function _accept(uint256 id, Limits memory limits) private returns (bool settled) {
        Order storage order = _orders[id];
        if (order.maker == address(0)) revert UnknownOrder();
        if (msg.sender == order.maker) revert MakerCannotAccept();

        address buyer = order.side == Side.Sell ? msg.sender : order.maker;
        address seller = order.side == Side.Sell ? order.maker : msg.sender;
        if (order.status != Status.Open) return _refuse(id, Codes.OFFER_NOT_OPEN, 0);
        if (block.timestamp > order.expiresAt) return _refuse(id, Codes.OFFER_EXPIRED, order.expiresAt);
        NavRead memory navRead;
        {
            FundInfo storage info = _funds[order.fund];
            if (info.paused) return _refuse(id, Codes.PAUSED, 0);

            (uint256 navUsd6, uint64 navTs, bool fresh, INavSource.Source source) = info.nav.navWithSource();
            if (!fresh) return _refuse(id, Codes.ORACLE_STALE, 0);
            uint256 lowerBound = navUsd6 * (BPS - bandBps) / BPS;
            uint256 upperBound = navUsd6 * (BPS + bandBps) / BPS;
            if (order.price < lowerBound || order.price > upperBound) {
                return _refuse(id, Codes.PRICE_OUT_OF_BAND, navUsd6);
            }
            navRead = NavRead(uint8(source), navTs);
        }

        // Saldo antes das regras: sem cotas suficientes, a carencia reportada pelo modulo seria enganosa.
        FundToken fund = FundToken(order.fund);
        uint256 shareBalance = fund.balanceOf(seller);
        if (shareBalance < order.qty) return _refuse(id, Codes.INSUFFICIENT_SHARES, shareBalance);
        Failure[] memory failures = fund.preview(seller, buyer, order.qty);
        if (failures.length != 0) return _refuse(id, failures[0].code, failures[0].data);
        uint256 shareAllowance = fund.allowance(seller, address(this));
        if (shareAllowance < order.qty) return _refuse(id, Codes.SHARES_ALLOWANCE, shareAllowance);

        Quote memory q = quote(id, msg.sender);
        if (!_fundsReady(id, buyer, q.buyerPays)) return false;
        if (q.buyerPays > limits.maxBuyerPays) return _refuse(id, Codes.QUOTE_CHANGED, q.buyerPays);
        if (q.sellerReceives < limits.minSellerReceives) return _refuse(id, Codes.QUOTE_CHANGED, q.sellerReceives);

        _executeSettlement(id, order, buyer, seller, q, navRead);
        return true;
    }

    function _fundsReady(uint256 id, address buyer, uint256 buyerPays) private returns (bool) {
        uint256 balance = usd.balanceOf(buyer);
        if (balance < buyerPays) return _refuse(id, Codes.INSUFFICIENT_FUNDS, balance);
        uint256 allowance = usd.allowance(buyer, address(this));
        if (allowance < buyerPays) return _refuse(id, Codes.FUNDS_ALLOWANCE, allowance);
        return true;
    }

    function _executeSettlement(
        uint256 id,
        Order storage order,
        address buyer,
        address seller,
        Quote memory q,
        NavRead memory navRead
    ) private {
        order.status = Status.Settled;
        address fund = order.fund;
        if (!FundToken(fund).transferFrom(seller, buyer, order.qty)) revert ShareTransferFailed();
        if (!usd.transferFrom(buyer, seller, q.sellerReceives)) revert PaymentFailed();
        if (q.treasuryAmount > 0 && !usd.transferFrom(buyer, treasury, q.treasuryAmount)) revert TreasuryPaymentFailed();
        emit Settled(
            id,
            fund,
            buyer,
            seller,
            order.qty,
            order.price,
            q.buyerPays,
            q.sellerReceives,
            q.treasuryAmount,
            navRead.source,
            navRead.ts
        );
    }

    function _refuse(uint256 id, uint8 code, uint256 data) private returns (bool) {
        emit SettlementRefused(id, _orders[id].fund, code, data);
        return false;
    }

    function createSell(address fund, uint256 qty, uint256 price, uint64 expiresAt) external returns (uint256 id) {
        return _create(fund, Side.Sell, qty, price, expiresAt);
    }

    function createBuy(address fund, uint256 qty, uint256 price, uint64 expiresAt) external returns (uint256 id) {
        return _create(fund, Side.Buy, qty, price, expiresAt);
    }

    function cancel(uint256 id) external {
        Order storage order = _orders[id];
        if (order.maker == address(0)) revert UnknownOrder();
        if (msg.sender != order.maker) revert NotMaker();
        if (order.status != Status.Open) revert TransferRestricted(Codes.OFFER_NOT_OPEN, 0);
        if (block.timestamp > order.expiresAt) revert TransferRestricted(Codes.OFFER_EXPIRED, order.expiresAt);

        order.status = Status.Cancelled;
        emit OrderCancelled(id, order.fund);
    }

    function status(uint256 id) public view returns (Status) {
        Order storage order = _orders[id];
        if (order.maker == address(0)) revert UnknownOrder();
        if (order.status == Status.Open && block.timestamp > order.expiresAt) return Status.Expired;
        return order.status;
    }

    function getOrder(uint256 id) external view returns (Order memory order) {
        order = _orders[id];
        if (order.maker == address(0)) revert UnknownOrder();
        if (order.status == Status.Open && block.timestamp > order.expiresAt) order.status = Status.Expired;
    }

    function _create(address fund, Side side, uint256 qty, uint256 price, uint64 expiresAt)
        private
        returns (uint256 id)
    {
        FundInfo storage info = _funds[fund];
        if (!info.registered) revert FundNotRegistered(fund);
        if (info.paused) revert TransferRestricted(Codes.PAUSED, 0);
        if (qty == 0) revert ZeroQuantity();
        if (price == 0) revert ZeroPrice();
        if (expiresAt <= block.timestamp) revert InvalidExpiry();

        Failure[] memory failures = FundToken(fund).preview(msg.sender, msg.sender, 0);
        for (uint256 i; i < failures.length; ++i) {
            if (failures[i].code != Codes.CONCENTRATION_LIMIT) {
                revert TransferRestricted(failures[i].code, failures[i].data);
            }
        }

        (uint256 navUsd6,, bool fresh,) = info.nav.navWithSource();
        if (!fresh) revert TransferRestricted(Codes.ORACLE_STALE, 0);
        uint256 lowerBound = navUsd6 * (BPS - bandBps) / BPS;
        uint256 upperBound = navUsd6 * (BPS + bandBps) / BPS;
        if (price < lowerBound || price > upperBound) {
            revert TransferRestricted(Codes.PRICE_OUT_OF_BAND, navUsd6);
        }

        id = nextId++;
        _orders[id] = Order(msg.sender, side, qty, price, expiresAt, Status.Open, fund);
        emit OrderCreated(id, fund, msg.sender, side, qty, price, expiresAt);
    }
}
