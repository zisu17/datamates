-- 월별 거래량과 가격. 구별 행과 «서울 전체» 행이 함께 있다.
-- 소수 두 자리 값의 중위는 자리를 늘려 낸다. 그대로 두면 DuckDB 가 셋째 자리를 자른다.
-- 중위값은 나중에 합칠 수 없어서, 서울 전체는 25개 구의 평균이 아니라 따로 계산한다.
with trade as (
    select
        coalesce(sigungu_name, '서울 전체')                      as sigungu_name,
        deal_month,
        bool_or(is_provisional)                                 as is_provisional,
        count_if(not is_cancelled)                              as trade_count,
        count_if(is_cancelled)                                  as cancelled_count,
        median(case when not is_cancelled then deal_amount_manwon end) as trade_median_manwon,
        median(case when not is_cancelled then price_per_pyeong::decimal(18, 4) end) as price_per_pyeong_median
    from {{ ref('fct_apt_trade') }}
    group by grouping sets ((sigungu_name, deal_month), (deal_month))
),

rent as (
    select
        coalesce(sigungu_name, '서울 전체')                      as sigungu_name,
        deal_month,
        bool_or(is_provisional)                                 as is_provisional,
        count(*)                                                as rent_count,
        count_if(rent_type = '전세')                            as jeonse_count,
        median(case when rent_type = '전세' then deposit_manwon end) as jeonse_median_manwon
    from {{ ref('fct_apt_rent') }}
    group by grouping sets ((sigungu_name, deal_month), (deal_month))
)

select
    coalesce(t.sigungu_name, r.sigungu_name)                    as sigungu_name,
    coalesce(t.deal_month, r.deal_month)                        as deal_month,
    coalesce(t.is_provisional, r.is_provisional)                as is_provisional,
    coalesce(t.trade_count, 0)                                  as trade_count,
    coalesce(t.cancelled_count, 0)                              as cancelled_count,
    cast(t.cancelled_count * 100.0 / nullif(t.trade_count + t.cancelled_count, 0) as decimal(9, 2)) as cancel_rate,
    {{ whole('t.trade_median_manwon') }}                        as trade_median_manwon,
    cast(t.price_per_pyeong_median as decimal(18, 2))           as price_per_pyeong_median,
    coalesce(r.rent_count, 0)                                   as rent_count,
    coalesce(r.jeonse_count, 0)                                 as jeonse_count,
    cast(r.jeonse_count * 100.0 / nullif(r.rent_count, 0) as decimal(9, 2)) as jeonse_share,
    {{ whole('r.jeonse_median_manwon') }}                       as jeonse_median_manwon
from trade t
full join rent r on r.sigungu_name = t.sigungu_name and r.deal_month = t.deal_month
